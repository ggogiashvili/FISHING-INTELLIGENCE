import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import Anthropic from '@anthropic-ai/sdk';
import { db, nowIso } from '../db/db.ts';
import { seed } from '../pipeline/seed.ts';
import { routes } from '../api/routes.ts';
import { __setClientForTests, getOrCreateConversation, runTurn, type AssistantEvent } from './agent.ts';

// ── A scripted stand-in for client.beta.messages.stream() ────────────────────
type Round = { text?: string; content: any[]; stop: string } | { throws: Error };
function fakeClient(rounds: Round[], calls: any[]) {
  return {
    beta: {
      messages: {
        stream(params: any) {
          calls.push(JSON.parse(JSON.stringify(params)));
          const r = rounds.shift();
          if (!r) throw new Error('no more scripted rounds');
          if ('throws' in r) throw r.throws;
          const events = r.text ? [...r.text].map((ch) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ch } })) : [];
          const message = {
            id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: r.content, stop_reason: r.stop,
            usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
          };
          return { async *[Symbol.asyncIterator]() { yield* events; }, finalMessage: async () => message };
        },
      },
    },
  };
}

async function collect(gen: AsyncGenerator<AssistantEvent>) {
  const out: AssistantEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

seed();
const ts = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000 + 3 * 3600_000).toISOString();
const insPred = db.prepare(`INSERT OR REPLACE INTO predictions(location_id, ts, computed_at, model_version, score, confidence, detail) VALUES (?, ?, ?, 'test', ?, 0.7, ?)`);
insPred.run('paravani', ts, nowIso(), 71, JSON.stringify({ s: { whitefish: 71 }, safety: [] }));
insPred.run('tbilisi_sea', ts, nowIso(), 55, JSON.stringify({ s: { common_carp: 55 }, safety: [] }));
const app = Fastify();
await app.register(routes);
await app.ready();

test('agent loop: streams text, runs a tool, feeds results back, keeps append-only history', async () => {
  const calls: any[] = [];
  __setClientForTests(fakeClient([
    { text: 'Checking. ', content: [{ type: 'text', text: 'Checking. ' }, { type: 'tool_use', id: 'tu_1', name: 'find_best_locations', input: { limit: 2 } }], stop: 'tool_use' },
    { text: 'Go to Paravani.', content: [{ type: 'text', text: 'Go to Paravani.' }], stop: 'end_turn' },
  ], calls));
  const conv = getOrCreateConversation(undefined, 'ip:test-1');
  assert.notEqual(conv, 'forbidden');
  if (conv === 'forbidden') return;
  const events = await collect(runTurn(conv, 'Where should I fish?', { app, lang: 'en', userLocation: { lat: 41.7, lon: 44.8 } }));

  assert.equal(events[0].type, 'meta');
  assert.equal(events.filter((e) => e.type === 'text').map((e) => (e as any).delta).join(''), 'Checking. Go to Paravani.');
  assert.deepEqual(events.filter((e) => e.type === 'tool').map((e) => (e as any).status), ['start', 'done']);
  const locs = events.find((e) => e.type === 'locations') as any;
  assert.deepEqual(locs.ids.slice(0, 2), ['paravani', 'tbilisi_sea']);
  const done = events.at(-1) as any;
  assert.equal(done.type, 'done');
  assert.equal(done.usage.rounds, 2);
  assert.equal(done.usage.cacheRead, 160);

  // Request shape: model, effort, fallbacks, caching, eager tool streaming.
  const req = calls[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.deepEqual(req.output_config, { effort: 'medium' });
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(req.system[0].cache_control.type, 'ephemeral');
  assert.equal(req.tools.length, 6);
  assert.ok(req.tools.every((t: any) => t.eager_input_streaming === true));
  assert.match(req.system[0].text, /paravani \| Paravani Lake \| ფარავნის ტბა/);
  // Volatile context lives in a mid-conversation system message, not the cached system prompt.
  assert.equal(req.messages[1].role, 'system');
  assert.match(req.messages[1].content, /Asia\/Tbilisi.*lat 41\.700, lon 44\.800/);
  assert.equal(req.system[0].text, calls[1].system[0].text, 'system prompt must be byte-stable across rounds');

  // Second round sees the tool result; history is user, system, assistant, user(tool_result), assistant.
  const tr = calls[1].messages[3].content[0];
  assert.equal(tr.type, 'tool_result');
  assert.equal(tr.tool_use_id, 'tu_1');
  assert.equal(JSON.parse(tr.content).results[0].location_id, 'paravani');
  assert.deepEqual(conv.messages.map((m) => m.role), ['user', 'system', 'assistant', 'user', 'assistant']);
});

test('agent loop: invalid tool input becomes an is_error result instead of running the tool', async () => {
  const calls: any[] = [];
  __setClientForTests(fakeClient([
    { content: [{ type: 'tool_use', id: 'tu_x', name: 'get_location_details', input: { location_id: 'atlantis' } }], stop: 'tool_use' },
    { text: 'Sorry, unknown place.', content: [{ type: 'text', text: 'Sorry, unknown place.' }], stop: 'end_turn' },
  ], calls));
  const conv = getOrCreateConversation(undefined, 'ip:test-2');
  if (conv === 'forbidden') return;
  const events = await collect(runTurn(conv, 'Atlantis?', { app, lang: 'ka', userLocation: null }));
  const tr = calls[1].messages[3].content[0];
  assert.equal(tr.is_error, true);
  assert.match(tr.content, /unknown location_id/);
  assert.ok(events.some((e) => e.type === 'tool' && (e as any).status === 'error'));
  assert.match(calls[0].messages[1].content, /Interface language: ka.*not shared/);
});

test('agent loop: auth failure reports not_configured (localized) and leaves history valid', async () => {
  __setClientForTests(fakeClient([{ throws: new Anthropic.AuthenticationError(401, { type: 'error' }, 'invalid x-api-key', new Headers()) }], []));
  const conv = getOrCreateConversation(undefined, 'ip:test-3');
  if (conv === 'forbidden') return;
  const events = await collect(runTurn(conv, 'გამარჯობა', { app, lang: 'ka', userLocation: null }));
  const err = events.at(-1) as any;
  assert.equal(err.type, 'error');
  assert.equal(err.code, 'not_configured');
  assert.match(err.message, /ant auth login/);
  assert.match(err.message, /ასისტენტი/);
  // A system note must be followed by an assistant turn before the next user message.
  assert.deepEqual(conv.messages.map((m) => m.role), ['user', 'system', 'assistant']);
  assert.equal(conv.busy, false);
});

test('conversations can only be continued by their owner', () => {
  const c = getOrCreateConversation(undefined, 'user:1');
  if (c === 'forbidden') throw new Error('unexpected');
  assert.equal(getOrCreateConversation(c.id, 'user:2'), 'forbidden');
  assert.equal(getOrCreateConversation(c.id, 'user:1'), c);
});
