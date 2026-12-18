// Benchmark assistant speed across models/thinking levels (uses the configured provider key).
// Usage (in server/): npx tsx scripts/assistant-bench.ts
import Fastify from 'fastify';
import { routes } from '../src/api/routes.ts';
import { getOrCreateConversation, runTurn, provider } from '../src/assistant/agent.ts';

const CONFIGS = (process.env.BENCH_CONFIGS ?? 'gemini-4-hydrogen:low,gemini-helium:minimal,gemini-helium:low')
  .split(',').map((c) => { const [model, effort] = c.split(':'); return { model, effort }; });
const QUESTIONS: { lang: 'en' | 'ka'; text: string }[] = [
  { lang: 'en', text: 'Where should I go fishing tomorrow morning, and what bait should I bring?' },
  { lang: 'ka', text: 'სად ვითევზაო ამ შაბათ-კვირას კობრზე?' },
];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const app = Fastify();
await app.register(routes);
await app.ready();
console.log(`provider: ${provider()}`);
const rows: string[] = [];
for (const cfg of CONFIGS) {
  process.env.ASSISTANT_MODEL = cfg.model;
  process.env.ASSISTANT_REASONING = cfg.effort;
  for (const q of QUESTIONS) {
    const conv = getOrCreateConversation(undefined, `bench:${cfg.model}:${q.lang}:${Date.now()}`);
    if (conv === 'forbidden') throw new Error('unexpected');
    let text = '', error = '', usage: any = null;
    const tools: string[] = [];
    for await (const e of runTurn(conv, q.text, { app, lang: q.lang, userLocation: null })) {
      if (e.type === 'text') text += e.delta;
      else if (e.type === 'tool' && e.status === 'done') tools.push(e.name);
      else if (e.type === 'done') usage = e.usage;
      else if (e.type === 'error') error = `${e.code}: ${e.message}`;
    }
    const line = error
      ? `${cfg.model}:${cfg.effort} [${q.lang}] ERROR ${error}`
      : `${cfg.model}:${cfg.effort} [${q.lang}] first word ${(usage.firstTokenMs / 1000).toFixed(1)}s · total ${(usage.durationMs / 1000).toFixed(1)}s · rounds ${usage.rounds} · tools ${tools.join('+') || 'none'} · in ${usage.input} out ${usage.output} · ${text.length} chars · Georgian ok: ${q.lang === 'ka' ? /[\u10D0-\u10FF]/.test(text) : '-'}`;
    console.log(line);
    rows.push(line);
    if (process.env.BENCH_SHOW) console.log(`   > ${text.slice(0, 400).replace(/\s+/g, ' ')}`);
    await pause(8000); // stay well inside free-tier requests-per-minute limits
  }
}
await app.close();
process.exit(0);
