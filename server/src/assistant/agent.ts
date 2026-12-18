/**
 * Fishing assistant: a streaming tool-use loop over the platform's own data.
 *
 * Providers (ASSISTANT_PROVIDER):
 *  - "gemini" (default, free tier): Google Gemini through its OpenAI-compatible endpoint.
 *    Key: GEMINI_API_KEY (free from Google AI Studio). Default model: gemini-helium with minimal
 *    thinking — benchmarked ~7 s per answer versus ~65 s for gemini-4-hydrogen at "low".
 *    Free-tier prompts may be used by Google to improve its products; the UI says so.
 *  - "openai": any OpenAI-compatible chat-completions API (Groq, OpenRouter, Ollama, ...).
 *    OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY, ASSISTANT_MODEL.
 *  - "anthropic": Claude (Haiku 5.5 by default) via the Anthropic SDK, with prompt caching.
 *
 * Shared across providers: tools, system prompt, per-turn context note, limits, events.
 * History is append-only and stored in the provider's own message format.
 */
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { db, nowIso } from '../db/db.ts';
import type { Lang } from '../i18n/messages.ts';
import { localParts } from '../engine/conditions.ts';
import { API_TOOLS, TOOLS, TOOL_BY_NAME, catalogText, locationIdsIn, type ToolCtx } from './tools.ts';

export type Provider = 'gemini' | 'openai' | 'anthropic';

const DEFAULT_MODELS: Record<Provider, string> = {
  gemini: 'gemini-helium',
  openai: '',
  anthropic: 'claude-haiku-5-5',
};
const GEMINI_OPENAI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai/';

let providerOverride: Provider | null = null;
export function provider(): Provider {
  if (providerOverride) return providerOverride;
  const p = (process.env.ASSISTANT_PROVIDER ?? 'gemini').toLowerCase();
  return p === 'anthropic' || p === 'openai' ? p : 'gemini';
}
export function assistantModel(): string {
  return process.env.ASSISTANT_MODEL || DEFAULT_MODELS[provider()];
}
/** Kept for callers that read the model once (e.g. the live-check script). */
export const ASSISTANT_MODEL = assistantModel();

const MAX_TOOL_ROUNDS = 8;
const MAX_TURNS = 30;
const CONVERSATION_TTL_MS = 6 * 3600_000;

// ── Clients (lazy; injectable for tests) ─────────────────────────────────────

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;
const getAnthropic = () => (anthropicClient ??= new Anthropic());
function getOpenAI(): OpenAI {
  if (openaiClient) return openaiClient;
  if (provider() === 'gemini') {
    if (!process.env.GEMINI_API_KEY) throw new MissingCredentials();
    openaiClient = new OpenAI({ apiKey: process.env.GEMINI_API_KEY, baseURL: GEMINI_OPENAI_BASE });
  } else {
    if (!process.env.OPENAI_COMPAT_BASE_URL || !assistantModel()) throw new MissingCredentials();
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_COMPAT_API_KEY || 'none', baseURL: process.env.OPENAI_COMPAT_BASE_URL });
  }
  return openaiClient;
}
class MissingCredentials extends Error { constructor() { super('missing credentials'); } }

/** Test seams: inject stand-in clients (unit tests run without credentials). */
export const __setClientForTests = (c: unknown) => { anthropicClient = c as Anthropic; providerOverride = 'anthropic'; };
export const __setOpenAIClientForTests = (c: unknown, p: Provider = 'gemini') => { openaiClient = c as OpenAI; providerOverride = p; };

// ── System prompt (stable for the life of the process → cacheable) ───────────

let systemCache: string | null = null;
function systemPrompt(): string {
  if (systemCache) return systemCache;
  const { locs, species } = catalogText();
  systemCache = `You are the fishing assistant of Fishing Intelligence Georgia, a platform that forecasts fishing conditions at rivers, lakes and reservoirs in Georgia (the country).

Answer from the platform's data. Call the tools to get scores, forecasts, species knowledge and history; never invent numbers, locations, species presence, regulations or catch rates. If the data can't answer something, say so plainly.

How to read the data:
- The Fishing Score (0-100) is relative suitability: Excellent 90+, Very good 75+, Good 60+, Moderate 40+, Poor 20+, Very poor below 20. It is not a probability of catching fish. Give a catch probability only if a tool returns one (it is calibrated on verified reports); otherwise explain that the score is not a probability.
- Every prediction has a confidence level. Mention it when it is Low or Medium. Forecasts more than 3 days out are less reliable, and days 8-16 are only indicative; say so when you use them.
- Water temperature is modeled from air temperature, not measured.
- History comes from model hindcasts on reanalysis weather, not from recorded catches.
- Distances are straight-line, not driving distance.
- Species at locations added from OpenStreetMap are assumed from the river basin, water type and elevation; say so when it matters.
- Fishing regulations (closed seasons, size and bag limits, protected zones) are not in the data. When it matters, tell the user to check current rules with the Ministry of Environmental Protection and Agriculture of Georgia. Some locations carry safety notes; pass them on, as well as any thunderstorm, gust or ice warnings.

How to answer:
- Reply in the language of the interface given in the context note of the latest user message (Georgian "ka" or English "en"), unless the user clearly writes in the other language. Write natural, fluent Georgian; keep species and place names as the tools return them.
- Be practical and brief: lead with the recommendation (where, when, which species, bait and technique), then the one or two reasons that matter most from the data. Use short paragraphs and bullet lists; bold place names. No tables, no headings for short answers.
- "Near me" questions need the user's location; it is in the context note when the user has shared it. If it isn't, ask them to press "Near me" on the map or to name a town, which you can locate using the catalog coordinates.
- Resolve relative dates ("tomorrow", "this weekend") from the current local time in the context note.
- For broad questions, call find_best_locations once: each result already includes the best time, most active species, bait, technique and safety notes, so answer from it directly. Call get_location_details only when the user asks about one specific place in depth.

Location catalog (id | English name | Georgian name | water type | region | lat,lon):
${locs}

Species catalog (id | English | Georgian):
${species}`;
  return systemCache;
}

// ── Conversations (in memory, append-only, provider-specific message format) ──

interface Conversation {
  id: string;
  provider: Provider;
  messages: unknown[];
  turns: number;
  updatedAt: number;
  busy: boolean;
  owner: string; // user id or IP; a conversation can only be continued by its creator
}
const conversations = new Map<string, Conversation>();

function sweep() {
  const cutoff = Date.now() - CONVERSATION_TTL_MS;
  for (const [id, c] of conversations) if (c.updatedAt < cutoff) conversations.delete(id);
  while (conversations.size > 1000) conversations.delete(conversations.keys().next().value!);
}

export function getOrCreateConversation(id: string | undefined, owner: string): Conversation | 'forbidden' {
  sweep();
  if (id) {
    const c = conversations.get(id);
    if (c && c.provider === provider()) return c.owner === owner ? c : 'forbidden';
  }
  const c: Conversation = { id: randomUUID(), provider: provider(), messages: [], turns: 0, updatedAt: Date.now(), busy: false, owner };
  conversations.set(c.id, c);
  return c;
}

// ── Events streamed to the browser ───────────────────────────────────────────

export type AssistantEvent =
  | { type: 'meta'; conversationId: string; model: string }
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string; label: string; status: 'start' | 'done' | 'error' }
  | { type: 'locations'; ids: string[] }
  | { type: 'done'; usage: Usage; stop: string }
  | { type: 'error'; code: string; message: string };

interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; rounds: number; firstTokenMs?: number; durationMs?: number }

function notConfigured(lang: Lang): string {
  const p = provider();
  if (p === 'gemini') return lang === 'ka'
    ? 'ასისტენტი ჯერ არ არის დაკავშირებული AI-სთან. სერვერის ადმინისტრატორმა უნდა მიუთითოს GEMINI_API_KEY (უფასო გასაღები Google AI Studio-დან).'
    : 'The assistant is not connected to an AI model yet. The server administrator needs to set GEMINI_API_KEY (a free key from Google AI Studio).';
  if (p === 'openai') return lang === 'ka'
    ? 'ასისტენტი ჯერ არ არის დაკავშირებული AI-სთან. სერვერის ადმინისტრატორმა უნდა მიუთითოს OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY და ASSISTANT_MODEL.'
    : 'The assistant is not connected to an AI model yet. The server administrator needs to set OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY and ASSISTANT_MODEL.';
  return lang === 'ka'
    ? 'ასისტენტი ჯერ არ არის დაკავშირებული Claude-თან. სერვერის ადმინისტრატორმა უნდა შეასრულოს `ant auth login` ან მიუთითოს ANTHROPIC_API_KEY.'
    : 'The assistant is not connected to Claude yet. The server administrator needs to sign in with `ant auth login` or set ANTHROPIC_API_KEY.';
}

const ERR: Record<string, Record<Lang, string>> = {
  busy: { en: 'The assistant is busy or has reached its free usage limit. Please try again in a minute.', ka: 'ასისტენტი დატვირთულია ან უფასო ლიმიტი ამოიწურა. სცადეთ ერთ წუთში.' },
  refusal: { en: 'I can’t help with that request.', ka: 'ამ მოთხოვნაში დახმარებას ვერ შევძლებ.' },
  too_long: { en: 'This conversation is getting long — please start a new one.', ka: 'საუბარი ძალიან გაგრძელდა — გთხოვთ, დაიწყოთ ახალი.' },
  failed: { en: 'Something went wrong while answering. Please try again.', ka: 'პასუხის მომზადებისას შეცდომა მოხდა. სცადეთ ხელახლა.' },
  in_progress: { en: 'Please wait for the current answer to finish.', ka: 'დაელოდეთ მიმდინარე პასუხის დასრულებას.' },
};
const errMessage = (code: string, lang: Lang) => (code === 'not_configured' ? notConfigured(lang) : ERR[code][lang]);

function contextNote(lang: Lang, userLocation: ToolCtx['userLocation']): string {
  const now = new Date();
  const lp = localParts(now.toISOString());
  const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][lp.dow];
  const time = `${lp.date} ${String(lp.hour).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
  return `Current local time in Georgia (Asia/Tbilisi, UTC+4): ${wd} ${time}. Interface language: ${lang}. ` +
    (userLocation ? `The user shared their location: lat ${userLocation.lat.toFixed(3)}, lon ${userLocation.lon.toFixed(3)}.` : 'The user has not shared their location.');
}

function logUsage(conv: Conversation, u: Usage, stop: string) {
  db.prepare(`INSERT INTO assistant_usage(conversation_id, owner, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, rounds, stop, created_at, first_token_ms, duration_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(conv.id, conv.owner, assistantModel(), u.input, u.output, u.cacheRead, u.cacheWrite, u.rounds, stop, nowIso(), u.firstTokenMs ?? null, u.durationMs ?? null);
}

/** Run one tool call with validation; returns the result text and whether it failed. */
async function execTool(name: string, rawInput: unknown, ctx: ToolCtx, emit: (e: AssistantEvent) => void): Promise<{ content: string; isError: boolean }> {
  const tool = TOOL_BY_NAME.get(name);
  const label = tool?.label[ctx.lang] ?? name;
  emit({ type: 'tool', name, label, status: 'start' });
  if (!tool) { emit({ type: 'tool', name, label, status: 'error' }); return { content: `Unknown tool ${name}`, isError: true }; }
  const parsed = tool.schema.safeParse(rawInput);
  if (!parsed.success) {
    emit({ type: 'tool', name, label, status: 'error' });
    return { content: `Invalid input: ${parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`, isError: true };
  }
  try {
    const out = await tool.run(parsed.data as never, ctx);
    const ids = locationIdsIn(out);
    if (ids.length) emit({ type: 'locations', ids });
    emit({ type: 'tool', name, label, status: 'done' });
    return { content: JSON.stringify(out), isError: false };
  } catch (e) {
    emit({ type: 'tool', name, label, status: 'error' });
    return { content: (e as Error).message.slice(0, 500), isError: true };
  }
}

function classifyError(err: unknown): string {
  if (err instanceof MissingCredentials) return 'not_configured';
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'not_configured';
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) return 'busy';
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) return 'not_configured';
  if (err instanceof OpenAI.RateLimitError || err instanceof OpenAI.InternalServerError) return 'busy';
  if (err instanceof OpenAI.APIError && (err.status === 400 || err.status === 404) && /api key|API_KEY/i.test(err.message)) return 'not_configured';
  if (!(err instanceof Anthropic.APIError) && !(err instanceof OpenAI.APIError) && /credential|api key|apiKey|authentication/i.test(String((err as Error)?.message))) return 'not_configured';
  return 'failed';
}

/**
 * Run one user turn. Yields events as they happen; the caller forwards them over SSE.
 */
export async function* runTurn(conv: Conversation, userText: string, ctx: ToolCtx): AsyncGenerator<AssistantEvent> {
  const lang = ctx.lang;
  yield { type: 'meta', conversationId: conv.id, model: assistantModel() };
  if (conv.busy) { yield { type: 'error', code: 'in_progress', message: ERR.in_progress[lang] }; return; }
  if (conv.turns >= MAX_TURNS) { yield { type: 'error', code: 'too_long', message: ERR.too_long[lang] }; return; }
  conv.busy = true;
  conv.turns++;
  conv.updatedAt = Date.now();

  // Events produced inside the provider loops are queued and yielded in order.
  const queue: AssistantEvent[] = [];
  const t0 = Date.now();
  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, rounds: 0 };
  const emit = (e: AssistantEvent) => {
    if (e.type === 'text' && usage.firstTokenMs === undefined) usage.firstTokenMs = Date.now() - t0;
    queue.push(e);
  };
  try {
    const loop = conv.provider === 'anthropic' ? anthropicTurn(conv, userText, ctx, emit, usage) : openaiTurn(conv, userText, ctx, emit, usage);
    let stop = 'end_turn';
    for (;;) {
      const step = await loop.next();
      while (queue.length) yield queue.shift()!;
      if (step.done) { stop = step.value; break; }
    }
    usage.durationMs = Date.now() - t0;
    logUsage(conv, usage, stop);
    yield { type: 'done', usage, stop };
  } catch (err) {
    while (queue.length) yield queue.shift()!;
    const code = classifyError(err);
    console.error('[assistant]', conv.provider, code, (err as Error)?.message);
    repairHistory(conv);
    yield { type: 'error', code, message: errMessage(code, lang) };
  } finally {
    conv.busy = false;
    conv.updatedAt = Date.now();
  }
}

/** Keep history valid for the next turn after an error (append-only). */
function repairHistory(conv: Conversation) {
  const last = conv.messages[conv.messages.length - 1] as any;
  if (!last) return;
  if (conv.provider === 'anthropic') {
    if (last.role === 'system') conv.messages.push({ role: 'assistant', content: '(The previous answer was interrupted.)' });
    if (last.role === 'assistant' && Array.isArray(last.content)) {
      const pending = last.content.filter((b: any) => b.type === 'tool_use');
      if (pending.length) conv.messages.push({ role: 'user', content: pending.map((b: any) => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: 'Interrupted.' })) });
    }
  } else {
    if (last.role === 'user') conv.messages.push({ role: 'assistant', content: '(The previous answer was interrupted.)' });
    if (last.role === 'assistant' && last.tool_calls?.length) {
      for (const tc of last.tool_calls) conv.messages.push({ role: 'tool', tool_call_id: tc.id, content: 'Interrupted.' });
    }
  }
}

// ── Claude (Anthropic Messages API) ──────────────────────────────────────────

async function* anthropicTurn(conv: Conversation, userText: string, ctx: ToolCtx, emit: (e: AssistantEvent) => void, usage: Usage): AsyncGenerator<void, string> {
  const messages = conv.messages as Anthropic.Beta.BetaMessageParam[];
  messages.push({ role: 'user', content: userText });
  // Mid-conversation system note: volatile context without touching the cached prefix.
  messages.push({ role: 'system', content: contextNote(ctx.lang, ctx.userLocation) } as unknown as Anthropic.Beta.BetaMessageParam);
  let stop = 'end_turn';
  let retries = 0;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const stream = getAnthropic().beta.messages.stream({
      model: assistantModel(),
      max_tokens: 64000,
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: systemPrompt(), cache_control: { type: 'ephemeral' } }],
      tools: API_TOOLS,
      messages,
    });
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') { emit({ type: 'text', delta: event.delta.text }); yield; }
    }
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      retries = 0;
    } catch (err) {
      if (err instanceof Anthropic.APIError || retries++ >= 2) throw err;
      round--;
      continue;
    }
    usage.rounds++;
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
    stop = message.stop_reason ?? 'unknown';
    // Append the full content (thinking blocks included) — never edit history.
    messages.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] });
    if (message.stop_reason === 'refusal') { emit({ type: 'text', delta: `\n\n${ERR.refusal[ctx.lang]}` }); break; }
    if (message.stop_reason === 'pause_turn') continue;
    const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
    if (message.stop_reason !== 'tool_use' || toolUses.length === 0) break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const tu of toolUses) {
      const r = await execTool(tu.name, tu.input, ctx, emit);
      yield;
      results.push({ type: 'tool_result', tool_use_id: tu.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
    if (round === MAX_TOOL_ROUNDS - 1) stop = 'max_rounds';
  }
  return stop;
}

// ── OpenAI-compatible chat completions (Gemini free tier, Groq, OpenRouter, Ollama…) ──

/**
 * Least thinking each Gemini model accepts — the assistant's tools already did the reasoning-heavy work.
 * "minimal" is accepted by gemini-helium and Gemini 3 Flash models; other Gemini 4 models need "low".
 * Override with ASSISTANT_REASONING (e.g. "low", "medium"; "default" sends nothing).
 */
export function reasoningEffort(): string | null {
  const env = process.env.ASSISTANT_REASONING;
  if (env) return env === 'default' ? null : env;
  if (provider() !== 'gemini') return null;
  const m = assistantModel();
  return /helium|flash/i.test(m) ? 'minimal' : 'low';
}

const OPENAI_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = TOOLS.map((t) => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.input_schema as Record<string, unknown> },
}));

type ToolCallAcc = { id: string; type: 'function'; function: { name: string; arguments: string }; [extra: string]: unknown };

async function* openaiTurn(conv: Conversation, userText: string, ctx: ToolCtx, emit: (e: AssistantEvent) => void, usage: Usage): AsyncGenerator<void, string> {
  const messages = conv.messages as OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  // Context goes into the user message: not every compatible API accepts mid-conversation system messages.
  messages.push({ role: 'user', content: `[Context: ${contextNote(ctx.lang, ctx.userLocation)}]\n\n${userText}` });
  let stop = 'stop';
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const stream = await getOpenAI().chat.completions.create({
      model: assistantModel(),
      messages: [{ role: 'system', content: systemPrompt() }, ...messages],
      tools: OPENAI_TOOLS,
      tool_choice: 'auto',
      stream: true,
      ...(reasoningEffort() ? { reasoning_effort: reasoningEffort() as OpenAI.ReasoningEffort } : {}),
      stream_options: { include_usage: true },
    });
    let text = '';
    const calls: ToolCallAcc[] = [];
    let finish: string | null = null;
    let roundUsage: OpenAI.CompletionUsage | null = null;
    for await (const chunk of stream) {
      // Some compatible APIs (Gemini) repeat cumulative usage on every chunk: keep the latest, count it once.
      if (chunk.usage) roundUsage = chunk.usage;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.delta?.content) { text += choice.delta.content; emit({ type: 'text', delta: choice.delta.content }); yield; }
      for (const d of choice.delta?.tool_calls ?? []) {
        const i = d.index ?? calls.length;
        const acc = (calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
        // Keep provider extras (e.g. Gemini thought signatures) so they go back unchanged.
        for (const [k, v] of Object.entries(d)) if (!['index', 'function', 'id', 'type'].includes(k) && v != null) acc[k] = v;
        if (d.id) acc.id = d.id;
        if (d.function?.name) acc.function.name += d.function.name;
        if (d.function?.arguments) acc.function.arguments += d.function.arguments;
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
    usage.rounds++;
    if (roundUsage) {
      usage.input += roundUsage.prompt_tokens ?? 0;
      usage.output += roundUsage.completion_tokens ?? 0;
      usage.cacheRead += (roundUsage as any).prompt_tokens_details?.cached_tokens ?? 0;
    }
    const toolCalls = calls.filter(Boolean).map((c, k) => ({ ...c, id: c.id || `call_${round}_${k}` }));
    stop = finish ?? 'stop';
    messages.push({ role: 'assistant', content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) } as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam);
    if (finish === 'content_filter') { emit({ type: 'text', delta: `\n\n${ERR.refusal[ctx.lang]}` }); break; }
    if (!toolCalls.length) break;
    if (finish === 'length') throw new Error('tool call truncated (length)');
    for (const tc of toolCalls) {
      let input: unknown;
      try { input = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch { input = undefined; }
      const r = input === undefined
        ? { content: 'Invalid JSON in tool arguments.', isError: true }
        : await execTool(tc.function.name, input, ctx, emit);
      yield;
      messages.push({ role: 'tool', tool_call_id: tc.id, content: r.content });
    }
    if (round === MAX_TOOL_ROUNDS - 1) stop = 'max_rounds';
  }
  return stop === 'stop' ? 'end_turn' : stop;
}

// ── Status helpers ───────────────────────────────────────────────────────────

/** Does this process have something the provider can authenticate with? (a hint, not a guarantee) */
export function credentialsHint(): boolean {
  const p = provider();
  if (p === 'gemini') return !!process.env.GEMINI_API_KEY;
  if (p === 'openai') return !!process.env.OPENAI_COMPAT_BASE_URL && !!assistantModel();
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return true;
  if (process.env.ANTHROPIC_FEDERATION_RULE_ID) return true;
  // `ant auth login` stores profiles here (Windows: %APPDATA%\Anthropic); the SDK reads them automatically.
  const dirs = [join(homedir(), '.config', 'anthropic')];
  if (process.env.APPDATA) dirs.push(join(process.env.APPDATA, 'Anthropic'));
  if (process.env.ANTHROPIC_CONFIG_DIR) dirs.push(process.env.ANTHROPIC_CONFIG_DIR);
  return dirs.some((d) => existsSync(d));
}

/** Who processes the questions, for the privacy note in the UI. */
export function providerInfo() {
  const p = provider();
  return {
    provider: p,
    model: assistantModel(),
    providerName: p === 'gemini' ? 'Google Gemini' : p === 'anthropic' ? 'Anthropic Claude' : (process.env.OPENAI_COMPAT_NAME ?? 'OpenAI-compatible API'),
    // Google's free tier may use prompts to improve its products.
    freeTierDataUse: p === 'gemini',
  };
}
