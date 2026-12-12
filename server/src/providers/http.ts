import { db, nowIso } from '../db/db.ts';
import { config } from '../config.ts';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Simple per-host token spacing so we never burst a free API. */
const lastCallByHost = new Map<string, number>();
const MIN_SPACING_MS = 250;

interface FetchOpts {
  /** Cache key; defaults to URL. */
  key?: string;
  /** Re-use cached body if younger than this many minutes (provider update interval). */
  maxAgeMin: number;
  retries?: number;
  timeoutMs?: number;
}

/**
 * GET JSON with: cache (respecting maxAge, Expires, Last-Modified), retry with exponential
 * backoff + jitter, 429/Retry-After handling and timeouts.
 * Returns { data, fromCache, fetchedAt }.
 */
export async function getJson<T>(url: string, opts: FetchOpts): Promise<{ data: T; fromCache: boolean; fetchedAt: string }> {
  const key = opts.key ?? url;
  const cached = db.prepare('SELECT * FROM http_cache WHERE key = ?').get(key) as
    | { fetched_at: string; expires_at: string | null; last_modified: string | null; body: string }
    | undefined;

  const now = Date.now();
  if (cached) {
    const age = (now - Date.parse(cached.fetched_at)) / 60000;
    const notExpired = cached.expires_at ? Date.parse(cached.expires_at) > now : true;
    if (age < opts.maxAgeMin && notExpired) {
      return { data: JSON.parse(cached.body) as T, fromCache: true, fetchedAt: cached.fetched_at };
    }
  }

  const host = new URL(url).host;
  const retries = opts.retries ?? 3;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const wait = (lastCallByHost.get(host) ?? 0) + MIN_SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallByHost.set(host, Date.now());

    try {
      const headers: Record<string, string> = { 'User-Agent': config.userAgent, Accept: 'application/json' };
      if (cached?.last_modified) headers['If-Modified-Since'] = cached.last_modified;

      const res = await fetch(url, { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 30000) });

      if (res.status === 304 && cached) {
        const expires = res.headers.get('expires');
        db.prepare('UPDATE http_cache SET fetched_at = ?, expires_at = ? WHERE key = ?')
          .run(nowIso(), expires ? new Date(expires).toISOString() : null, key);
        return { data: JSON.parse(cached.body) as T, fromCache: true, fetchedAt: nowIso() };
      }
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        throw Object.assign(new HttpError(res.status, `HTTP ${res.status} from ${host}`), { retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined });
      }
      if (!res.ok) {
        // 4xx other than 429 is not retryable.
        const text = await res.text().catch(() => '');
        throw Object.assign(new HttpError(res.status, `HTTP ${res.status} from ${host}: ${text.slice(0, 200)}`), { fatal: true });
      }

      const body = await res.text();
      const data = JSON.parse(body) as T;
      const expires = res.headers.get('expires');
      const fetchedAt = nowIso();
      db.prepare(`INSERT INTO http_cache(key, fetched_at, expires_at, last_modified, body) VALUES (?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET fetched_at=excluded.fetched_at, expires_at=excluded.expires_at,
        last_modified=excluded.last_modified, body=excluded.body`)
        .run(key, fetchedAt, expires ? new Date(expires).toISOString() : null, res.headers.get('last-modified'), body);
      return { data, fromCache: false, fetchedAt };
    } catch (e: any) {
      lastErr = e;
      if (e?.fatal || attempt === retries) break;
      const backoff = e?.retryAfterMs ?? Math.min(30000, 1000 * 2 ** attempt) + Math.random() * 500;
      await sleep(backoff);
    }
  }
  throw lastErr;
}

// ── Source health ────────────────────────────────────────────────────────────

export function registerSource(s: { id: string; name: string; domain: string; url: string; license: string }) {
  db.prepare(`INSERT INTO sources(id, name, domain, url, license) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, domain=excluded.domain, url=excluded.url, license=excluded.license`)
    .run(s.id, s.name, s.domain, s.url, s.license);
}

export function markSourceOk(id: string) {
  const t = nowIso();
  db.prepare(`UPDATE sources SET last_attempt_at=?, last_success_at=?, last_error=NULL, consecutive_failures=0, status='ok' WHERE id=?`).run(t, t, id);
}

export function markSourceError(id: string, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  db.prepare(`UPDATE sources SET last_attempt_at=?, last_error=?, consecutive_failures=consecutive_failures+1,
    status = CASE WHEN consecutive_failures + 1 >= 3 THEN 'down' ELSE 'degraded' END WHERE id=?`).run(nowIso(), msg.slice(0, 500), id);
}
