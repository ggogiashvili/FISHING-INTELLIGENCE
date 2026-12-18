// Live check of the AI assistant against the real Claude API.
//
// Fetches fresh weather, scores all locations, then asks the assistant one question in
// English and one in Georgian, and checks that it used the platform's tools and answered
// in the right language. Prints answers, token usage and an estimated cost per question.
//
// Credentials: any the SDK accepts (ANTHROPIC_API_KEY, `ant auth login`, or Workload
// Identity Federation env vars as set by .github/workflows/ci.yml).
//
// Usage (in server/):  DB_PATH=/tmp/fi-live.db npx tsx scripts/assistant-live.ts
import { appendFileSync } from 'node:fs';
import Fastify from 'fastify';
import { seed } from '../src/pipeline/seed.ts';
import { ingestWeather, recompute } from '../src/pipeline/jobs.ts';
import { getLocations } from '../src/engine/run.ts';
import { routes } from '../src/api/routes.ts';
import { getOrCreateConversation, runTurn, assistantModel, provider } from '../src/assistant/agent.ts';

// List prices (USD per million tokens). Gemini's free tier costs nothing within its rate limits.
// Claude Haiku 5.5: prompts ≤ 100K tokens; cache reads 0.1× input, 5-minute cache writes 1.25×.
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  gemini: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  anthropic: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  openai: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
const PRICE = PRICES[provider()];
const ASSISTANT_MODEL = assistantModel();

const QUESTIONS: { lang: 'en' | 'ka'; text: string }[] = [
  { lang: 'en', text: 'Where should I go fishing tomorrow morning, and what bait should I bring?' },
  { lang: 'ka', text: 'რომელ ტბაზე ვითევზაო ამ შაბათ-კვირას კობრზე?' },
];

seed();
const locs = getLocations();
console.log('Fetching weather and scoring locations…');
await ingestWeather(locs);
recompute(locs);

const app = Fastify();
await app.register(routes);
await app.ready();

const summary: string[] = [`## AI assistant live check (${ASSISTANT_MODEL})`, ''];
let failures = 0;

for (const q of QUESTIONS) {
  const conv = getOrCreateConversation(undefined, `ci:${q.lang}`);
  if (conv === 'forbidden') throw new Error('unexpected');
  let text = '';
  const tools: string[] = [];
  let usage: any = null, stop = '', error = '';
  const t0 = Date.now();
  for await (const e of runTurn(conv, q.text, { app, lang: q.lang, userLocation: null })) {
    if (e.type === 'text') text += e.delta;
    else if (e.type === 'tool' && e.status === 'done') tools.push(e.name);
    else if (e.type === 'done') { usage = e.usage; stop = e.stop; }
    else if (e.type === 'error') error = `${e.code}: ${e.message}`;
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  const cost = usage
    ? (usage.input * PRICE.input + usage.output * PRICE.output + usage.cacheRead * PRICE.cacheRead + usage.cacheWrite * PRICE.cacheWrite) / 1e6
    : 0;

  const problems: string[] = [];
  if (error) problems.push(error);
  if (!text.trim()) problems.push('empty answer');
  if (!tools.length) problems.push('answered without using any platform tool');
  if (q.lang === 'ka' && !/[ა-ჿ]/.test(text)) problems.push('Georgian question was not answered in Georgian');
  if (stop && stop !== 'end_turn') problems.push(`stop reason ${stop}`);
  if (problems.length) failures++;

  console.log(`\n=== [${q.lang}] ${q.text}\n${text}\n--- tools: ${tools.join(', ') || 'none'} · ${seconds}s · usage ${JSON.stringify(usage)} · ~$${cost.toFixed(4)}`);
  if (problems.length) console.log(`!!! ${problems.join('; ')}`);
  summary.push(`### ${problems.length ? '❌' : '✅'} [${q.lang}] ${q.text}`, '', text || '_(no answer)_', '',
    `Tools: ${tools.join(', ') || 'none'} · ${seconds}s · input ${usage?.input ?? 0}, output ${usage?.output ?? 0}, cache read ${usage?.cacheRead ?? 0}, cache write ${usage?.cacheWrite ?? 0} · **~$${cost.toFixed(4)}**`,
    ...(problems.length ? ['', `**Problems:** ${problems.join('; ')}`] : []), '');
}

await app.close();
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
process.exit(failures ? 1 : 0);
