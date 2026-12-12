import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, nowIso } from '../db/db.ts';

export type Role = 'user' | 'trusted' | 'moderator' | 'admin';
const ROLE_RANK: Record<Role, number> = { user: 0, trusted: 1, moderator: 2, admin: 3 };
export const ROLES = Object.keys(ROLE_RANK) as Role[];

export interface User { id: number; email: string; display_name: string; role: Role; lang: string; created_at: string }

const COOKIE = 'fi_session';
const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

// ── Passwords ────────────────────────────────────────────────────────────────

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, n, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scryptSync(pw, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: SCRYPT.r, p: SCRYPT.p });
  return timingSafeEqual(expected, actual);
}

// ── Sessions ─────────────────────────────────────────────────────────────────

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function createSession(reply: FastifyReply, req: FastifyRequest, userId: number) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  db.prepare('INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(sha256(token), userId, nowIso(), expires.toISOString());
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), userId);
  const secure = req.protocol === 'https' ? '; Secure' : '';
  reply.header('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}

export function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const token = readCookie(req, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  reply.header('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function readCookie(req: FastifyRequest, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Resolve the signed-in user (cached per request). */
export function currentUser(req: FastifyRequest): User | null {
  const r = req as FastifyRequest & { _user?: User | null };
  if (r._user !== undefined) return r._user;
  const token = readCookie(req, COOKIE);
  let user: User | null = null;
  if (token) {
    user = (db.prepare(`SELECT u.id, u.email, u.display_name, u.role, u.lang, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), nowIso()) as unknown as User | undefined) ?? null;
  }
  r._user = user;
  return user;
}

export const hasRole = (u: User, min: Role) => ROLE_RANK[u.role] >= ROLE_RANK[min];

/** Guard for route handlers: returns the user or sends 401/403 and returns null. */
export function requireRole(req: FastifyRequest, reply: FastifyReply, min: Role = 'user'): User | null {
  const u = currentUser(req);
  if (!u) { reply.code(401).send({ error: 'Sign in required' }); return null; }
  if (!hasRole(u, min)) { reply.code(403).send({ error: 'Insufficient permissions' }); return null; }
  return u;
}

/**
 * Mutating requests must be JSON. Browsers can't send cross-site JSON without a CORS preflight,
 * which (with SameSite=Lax cookies) closes the classic CSRF hole.
 */
export function requireJson(req: FastifyRequest, reply: FastifyReply): boolean {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    reply.code(415).send({ error: 'Content-Type must be application/json' });
    return false;
  }
  return true;
}

export function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
}

// ── Brute-force throttling ───────────────────────────────────────────────────

const attempts = new Map<string, number[]>();
export function throttled(key: string, max = 10, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  const list = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  attempts.set(key, list);
  return list.length > max;
}
