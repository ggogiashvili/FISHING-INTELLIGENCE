import type { FastifyInstance } from 'fastify';
import { db } from '../db/db.ts';
import { asLang } from '../i18n/messages.ts';
import { currentUser, requireJson } from '../auth/auth.ts';
import { ASSISTANT_MODEL, credentialsHint, getOrCreateConversation, runTurn } from '../assistant/agent.ts';

/** Messages per rolling hour. Signed-in users get more; it protects the API budget. */
const LIMITS = { anonymous: 15, user: 60, moderator: 200 };

function sentLastHour(owner: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM assistant_usage WHERE owner = ? AND created_at >= datetime('now', '-1 hour')`).get(owner) as { n: number }).n;
}

export async function assistantRoutes(app: FastifyInstance) {
  app.get('/api/assistant/status', async (req) => {
    const user = currentUser(req);
    const owner = user ? `user:${user.id}` : `ip:${req.ip}`;
    const limit = !user ? LIMITS.anonymous : user.role === 'moderator' || user.role === 'admin' ? LIMITS.moderator : LIMITS.user;
    return { model: ASSISTANT_MODEL, credentialsDetected: credentialsHint(), limitPerHour: limit, usedThisHour: sentLastHour(owner) };
  });

  app.post<{ Body: any }>('/api/assistant/chat', async (req, reply) => {
    if (!requireJson(req, reply)) return;
    const b = (req.body ?? {}) as any;
    const message = typeof b.message === 'string' ? b.message.trim() : '';
    if (!message || message.length > 2000) return reply.code(400).send({ error: 'message must be 1–2000 characters' });
    const lang = asLang(b.lang);
    let userLocation: { lat: number; lon: number } | null = null;
    if (b.location && Number.isFinite(b.location.lat) && Number.isFinite(b.location.lon)
      && Math.abs(b.location.lat) <= 90 && Math.abs(b.location.lon) <= 180) userLocation = { lat: b.location.lat, lon: b.location.lon };

    const user = currentUser(req);
    const owner = user ? `user:${user.id}` : `ip:${req.ip}`;
    const limit = !user ? LIMITS.anonymous : user.role === 'moderator' || user.role === 'admin' ? LIMITS.moderator : LIMITS.user;
    if (sentLastHour(owner) >= limit) {
      return reply.code(429).send({ error: lang === 'ka' ? 'საათობრივი ლიმიტი ამოიწურა — სცადეთ მოგვიანებით.' : 'Hourly message limit reached — please try again later.' });
    }
    const conv = getOrCreateConversation(typeof b.conversationId === 'string' ? b.conversationId : undefined, owner);
    if (conv === 'forbidden') return reply.code(403).send({ error: 'Conversation belongs to someone else' });

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    let closed = false;
    res.on('close', () => { closed = true; });
    const send = (e: { type: string }) => { if (!closed) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); };
    const ping = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 15000);
    try {
      for await (const e of runTurn(conv, message, { app, lang, userLocation })) send(e);
    } finally {
      clearInterval(ping);
      if (!closed) res.end();
    }
  });
}
