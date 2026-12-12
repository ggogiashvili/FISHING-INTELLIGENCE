import type { FastifyInstance } from 'fastify';
import { db, nowIso } from '../db/db.ts';
import { SPECIES_BY_ID } from '../domain/species.ts';
import { getLocation } from '../engine/run.ts';
import { asLang, spName, t } from '../i18n/messages.ts';
import {
  ROLES, createSession, currentUser, destroySession, hashPassword, requireJson, requireRole, throttled, verifyPassword, type Role,
} from '../auth/auth.ts';
import { runOsmImport } from '../pipeline/osm.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const publicUser = (u: any) => ({ id: u.id, email: u.email, displayName: u.display_name, role: u.role, lang: u.lang, createdAt: u.created_at });

/** Users with ≥ 10 verified and ≤ 1 rejected reports become trusted reporters automatically. */
const TRUST_MIN_VERIFIED = 10;

export async function userRoutes(app: FastifyInstance) {
  // ── Authentication ─────────────────────────────────────────────────────────
  app.post<{ Body: any }>('/api/auth/register', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    if (throttled(`reg:${req.ip}`, 5, 60 * 60_000)) return reply.code(429).send({ error: 'Too many attempts, try later' });
    const email = String((req.body as any)?.email ?? '').trim().toLowerCase();
    const password = String((req.body as any)?.password ?? '');
    const displayName = String((req.body as any)?.displayName ?? '').trim();
    const lang = asLang((req.body as any)?.lang);
    if (!EMAIL_RE.test(email) || email.length > 200) return reply.code(400).send({ error: 'invalid_email' });
    if (password.length < 8 || password.length > 200) return reply.code(400).send({ error: 'weak_password' });
    if (displayName.length < 2 || displayName.length > 40) return reply.code(400).send({ error: 'invalid_name' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return reply.code(409).send({ error: 'email_taken' });

    // Bootstrap: ADMIN_EMAIL becomes admin; without it, the very first account does.
    const adminEmail = process.env.ADMIN_EMAIL?.toLowerCase();
    const first = (db.prepare('SELECT COUNT(*) n FROM users').get() as any).n === 0;
    const role: Role = adminEmail ? (email === adminEmail ? 'admin' : 'user') : first ? 'admin' : 'user';
    const res = db.prepare('INSERT INTO users(email, display_name, password_hash, role, lang, created_at) VALUES (?,?,?,?,?,?)')
      .run(email, displayName, hashPassword(password), role, lang, nowIso());
    const id = Number(res.lastInsertRowid);
    createSession(reply, req, id);
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) };
  });

  app.post<{ Body: any }>('/api/auth/login', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const email = String((req.body as any)?.email ?? '').trim().toLowerCase();
    if (throttled(`login:${req.ip}`) || throttled(`login:${email}`)) return reply.code(429).send({ error: 'too_many_attempts' });
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
    if (!u || !verifyPassword(String((req.body as any)?.password ?? ''), u.password_hash)) return reply.code(401).send({ error: 'invalid_credentials' });
    createSession(reply, req, u.id);
    return { user: publicUser(u) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const u = currentUser(req);
    if (!u) return { user: null };
    const unread = (db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(u.id) as any).n;
    return { user: publicUser(u), unreadNotifications: unread };
  });

  app.patch<{ Body: any }>('/api/me', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const u = requireRole(req, reply);
    if (!u) return;
    if ((req.body as any)?.lang) db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(asLang((req.body as any).lang), u.id);
    if (typeof (req.body as any)?.displayName === 'string') {
      const n = (req.body as any).displayName.trim();
      if (n.length < 2 || n.length > 40) return reply.code(400).send({ error: 'invalid_name' });
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(n, u.id);
    }
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
  });

  // ── Favorites ──────────────────────────────────────────────────────────────
  app.get('/api/me/favorites', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    return (db.prepare('SELECT location_id FROM favorites WHERE user_id = ? ORDER BY created_at').all(u.id) as any[]).map((r) => r.location_id);
  });

  app.put<{ Params: { id: string } }>('/api/me/favorites/:id', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    if (!getLocation(req.params.id)) return reply.code(404).send({ error: 'Location not found' });
    db.prepare('INSERT OR IGNORE INTO favorites(user_id, location_id, created_at) VALUES (?,?,?)').run(u.id, req.params.id, nowIso());
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/me/favorites/:id', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND location_id = ?').run(u.id, req.params.id);
    return { ok: true };
  });

  // ── Alerts ─────────────────────────────────────────────────────────────────
  app.get('/api/me/alerts', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    return (db.prepare('SELECT * FROM alert_rules WHERE user_id = ? ORDER BY created_at DESC').all(u.id) as any[]).map((r) => ({
      id: r.id, locationId: r.location_id, speciesId: r.species_id, minScore: r.min_score, active: !!r.active, lastFiredAt: r.last_fired_at,
    }));
  });

  app.post<{ Body: any }>('/api/me/alerts', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const u = requireRole(req, reply);
    if (!u) return;
    const { locationId, speciesId } = (req.body ?? {}) as any;
    const minScore = Math.round(Number((req.body as any)?.minScore));
    if (!getLocation(locationId)) return reply.code(400).send({ error: 'Unknown location' });
    if (speciesId && !SPECIES_BY_ID.has(speciesId)) return reply.code(400).send({ error: 'Unknown species' });
    if (!(minScore >= 30 && minScore <= 100)) return reply.code(400).send({ error: 'minScore must be 30–100' });
    if ((db.prepare('SELECT COUNT(*) n FROM alert_rules WHERE user_id = ?').get(u.id) as any).n >= 20) return reply.code(400).send({ error: 'Maximum 20 alerts' });
    const r = db.prepare('INSERT INTO alert_rules(user_id, location_id, species_id, min_score, created_at) VALUES (?,?,?,?,?)').run(u.id, locationId, speciesId || null, minScore, nowIso());
    return { id: Number(r.lastInsertRowid) };
  });

  app.delete<{ Params: { id: string } }>('/api/me/alerts/:id', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    db.prepare('DELETE FROM alert_rules WHERE id = ? AND user_id = ?').run(Number(req.params.id), u.id);
    return { ok: true };
  });

  // ── Notifications ──────────────────────────────────────────────────────────
  app.get('/api/me/notifications', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    return (db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(u.id) as any[]).map((n) => ({
      id: n.id, kind: n.kind, title: n.title, body: n.body, locationId: n.location_id, targetTs: n.target_ts, createdAt: n.created_at, read: !!n.read_at,
    }));
  });

  app.post('/api/me/notifications/read', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowIso(), u.id);
    return { ok: true };
  });

  app.get('/api/me/reports', async (req, reply) => {
    const u = requireRole(req, reply);
    if (!u) return;
    return db.prepare(`SELECT r.id, r.location_id AS locationId, r.fished_at AS fishedAt, r.caught, r.species_id AS speciesId, r.count,
      r.status, r.moderation_note AS moderationNote, r.score_at_time AS scoreAtTime FROM catch_reports r WHERE r.user_id = ? ORDER BY r.fished_at DESC LIMIT 100`).all(u.id);
  });

  // ── Moderation ─────────────────────────────────────────────────────────────
  app.get<{ Querystring: { status?: string } }>('/api/mod/reports', async (req, reply) => {
    const u = requireRole(req, reply, 'moderator');
    if (!u) return;
    const status = ['pending', 'verified', 'rejected'].includes(req.query.status ?? '') ? req.query.status : 'pending';
    return db.prepare(`SELECT r.*, u.display_name AS reporter, u.role AS reporterRole,
        (SELECT COUNT(*) FROM catch_reports x WHERE x.user_id = r.user_id AND x.status = 'verified') AS reporterVerified,
        (SELECT COUNT(*) FROM catch_reports x WHERE x.user_id = r.user_id AND x.status = 'rejected') AS reporterRejected
      FROM catch_reports r LEFT JOIN users u ON u.id = r.user_id WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 200`).all(status as string);
  });

  app.post<{ Params: { id: string }; Body: any }>('/api/mod/reports/:id', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const u = requireRole(req, reply, 'moderator');
    if (!u) return;
    const action = (req.body as any)?.action;
    if (action !== 'verify' && action !== 'reject') return reply.code(400).send({ error: 'action must be verify or reject' });
    const rep = db.prepare('SELECT * FROM catch_reports WHERE id = ?').get(Number(req.params.id)) as any;
    if (!rep) return reply.code(404).send({ error: 'Report not found' });
    const note = typeof (req.body as any)?.note === 'string' ? (req.body as any).note.slice(0, 300) : null;
    db.prepare('UPDATE catch_reports SET status = ?, moderated_by = ?, moderated_at = ?, moderation_note = ? WHERE id = ?')
      .run(action === 'verify' ? 'verified' : 'rejected', u.id, nowIso(), note, rep.id);

    let promoted = false;
    if (rep.user_id) {
      const stats = db.prepare(`SELECT SUM(status='verified') AS v, SUM(status='rejected') AS r FROM catch_reports WHERE user_id = ?`).get(rep.user_id) as any;
      const reporter = db.prepare('SELECT role, lang FROM users WHERE id = ?').get(rep.user_id) as any;
      if (reporter?.role === 'user' && stats.v >= TRUST_MIN_VERIFIED && stats.r <= 1) {
        db.prepare(`UPDATE users SET role = 'trusted' WHERE id = ?`).run(rep.user_id);
        const lang = asLang(reporter.lang);
        db.prepare('INSERT INTO notifications(user_id, kind, title, body, created_at) VALUES (?,?,?,?,?)').run(rep.user_id, 'trusted',
          lang === 'ka' ? 'თქვენ გახდით სანდო მომხსენებელი' : 'You are now a trusted reporter',
          lang === 'ka' ? 'თქვენი ანგარიშები ახლა ავტომატურად დადასტურდება.' : 'Your reports are now verified automatically.', nowIso());
        promoted = true;
      }
    }
    return { ok: true, promoted };
  });

  // ── Administration ─────────────────────────────────────────────────────────
  app.get('/api/admin/users', async (req, reply) => {
    const u = requireRole(req, reply, 'admin');
    if (!u) return;
    return db.prepare(`SELECT u.id, u.email, u.display_name AS displayName, u.role, u.created_at AS createdAt, u.last_login_at AS lastLoginAt,
      (SELECT COUNT(*) FROM catch_reports r WHERE r.user_id = u.id) AS reports FROM users u ORDER BY u.created_at DESC LIMIT 500`).all();
  });

  app.post<{ Params: { id: string }; Body: any }>('/api/admin/users/:id/role', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const u = requireRole(req, reply, 'admin');
    if (!u) return;
    const role = (req.body as any)?.role as Role;
    if (!ROLES.includes(role)) return reply.code(400).send({ error: 'invalid role' });
    if (Number(req.params.id) === u.id && role !== 'admin') return reply.code(400).send({ error: 'You cannot demote yourself' });
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, Number(req.params.id));
    return { ok: true };
  });

  app.post('/api/admin/osm-import', async (req, reply) => {
    const u = requireRole(req, reply, 'admin');
    if (!u) return;
    return runOsmImport();
  });

  // ── OSM layers (public) ────────────────────────────────────────────────────
  let layerCache: { at: number; lang: string; body: unknown } | null = null;
  app.get('/api/layers/osm', async (req) => {
    const lang = asLang((req.query as any)?.lang);
    if (layerCache && layerCache.lang === lang && Date.now() - layerCache.at < 10 * 60_000) return layerCache.body;
    const rows = db.prepare('SELECT id, kind, name, name_en, lat, lon, tags, geometry FROM osm_features').all() as any[];
    const label = (r: any) => (lang === 'en' ? r.name_en || r.name : r.name || r.name_en) ?? null;
    const points = rows.filter((r) => r.kind !== 'protected_area').map((r) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { id: r.id, kind: r.kind, name: label(r) },
    }));
    const areas = rows.filter((r) => r.kind === 'protected_area' && r.geometry).map((r) => {
      const tags = JSON.parse(r.tags);
      return {
        type: 'Feature', geometry: JSON.parse(r.geometry),
        properties: { id: r.id, kind: r.kind, name: label(r), protectClass: tags.protect_class ?? null, designation: tags['protection_title'] ?? tags.designation ?? null },
      };
    });
    const body = {
      attribution: '© OpenStreetMap contributors (ODbL)',
      importedAt: (db.prepare('SELECT MAX(imported_at) AS t FROM osm_features').get() as any).t,
      points: { type: 'FeatureCollection', features: points },
      areas: { type: 'FeatureCollection', features: areas },
    };
    layerCache = { at: Date.now(), lang, body };
    return body;
  });
}

export { spName, t };
