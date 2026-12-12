/**
 * Fishing assistant: a manual, streaming tool-use loop on the Claude Messages API.
 *
 * - Model: Claude Opus 5.5, adaptive thinking (default), effort "medium" set explicitly.
 * - Server-side refusal fallback enabled ("default" routing by refusal category).
 * - Prompt caching: frozen system prompt + deterministic tool list, plus automatic caching
 *   of the conversation prefix. Volatile context (current time, user location) goes into a
 *   mid-conversation system message after each user turn, so the cached prefix never changes.
 * - History is append-only (thinking blocks are passed back unchanged).
 */
import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { db, nowIso } from '../db/db.ts';
import type { Lang } from '../i18n/messages.ts';
import { localParts } from '../engine/conditions.ts';
import { API_TOOLS, TOOL_BY_NAME, catalogText, locationIdsIn, type ToolCtx } from './tools.ts';

export const ASSISTANT_MODEL = 'claude-opus-5-5';
const MAX_TOOL_ROUNDS = 8;
const MAX_TURNS = 30;
const CONVERSATION_TTL_MS = 6 * 3600_000;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());
/** Test seam: inject a stand-in client (unit tests run without API credentials). */
export const __setClientForTests = (c: unknown) => { client = c as Anthropic; };

// ── System prompt (stable for the life of the process → cache hits) ──────────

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
- Fishing regulations (closed seasons, size and bag limits, protected zones) are not in the data. When it matters, tell the user to check current rules with the Ministry of Environmental Protection and Agriculture of Georgia. Some locations carry safety notes; pass them on, as well as any thunderstorm, gust or ice warnings.

How to answer:
- Reply in the language of the interface given in the latest system note (Georgian "ka" or English "en"), unless the user clearly writes in the other language. Write natural, fluent Georgian; keep species and place names as the tools return them.
- Be practical and brief: lead with the recommendation (where, when, which species, bait and technique), then the one or two reasons that matter most from the data. Use short paragraphs and bullet lists; bold place names. No tables, no headings for short answers.
- "Near me" questions need the user's location; it is in the latest system note when the user has shared it. If it isn't, ask them to press "Near me" on the map or to name a town, which you can locate using the catalog coordinates.
- Resolve relative dates ("tomorrow", "this weekend") from the current local time in the latest system note.
- For broad questions, use find_best_locations first; then get_location_details for the one or two best places when you need bait, technique and timing.

Location catalog (id | English name | Georgian name | water type | region | lat,lon | species ids, most abundant first):
${locs}

Species catalog (id | English | Georgian):
${species}`;
  return systemCache;
}

// ── Conversations (in memory, append-only) ───────────────────────────────────

interface Conversation {
  id: string;
  messages: Anthropic.Beta.BetaMessageParam[];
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
    if (c) return c.owner === owner ? c : 'forbidden';
  }
  const c: Conversation = { id: randomUUID(), messages: [], turns: 0, updatedAt: Date.now(), busy: false, owner };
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

interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; rounds: number }

const ERR: Record<string, Record<Lang, string>> = {
  not_configured: {
    en: 'The assistant is not connected to Claude yet. The server administrator needs to sign in with `ant auth login` or set ANTHROPIC_API_KEY.',
    ka: 'ასისტენტი ჯერ არ არის დაკავშირებული Claude-თან. სერვერის ადმინისტრატორმა უნდა შეასრულოს `ant auth login` ან მიუთითოს ANTHROPIC_API_KEY.',
  },
  busy: { en: 'The assistant is busy right now. Please try again in a minute.', ka: 'ასისტენტი ახლა დატვირთულია. სცადეთ ერთ წუთში.' },
  refusal: { en: 'I can’t help with that request.', ka: 'ამ მოთხოვნაში დახმარებას ვერ შევძლებ.' },
  too_long: { en: 'This conversation is getting long — please start a new one.', ka: 'საუბარი ძალიან გაგრძელდა — გთხოვთ, დაიწყოთ ახალი.' },
  failed: { en: 'Something went wrong while answering. Please try again.', ka: 'პასუხის მომზადებისას შეცდომა მოხდა. სცადეთ ხელახლა.' },
  in_progress: { en: 'Please wait for the current answer to finish.', ka: 'დაელოდეთ მიმდინარე პასუხის დასრულებას.' },
};

function contextNote(lang: Lang, userLocation: ToolCtx['userLocation']): string {
  const now = new Date();
  const lp = localParts(now.toISOString());
  const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][lp.dow];
  const time = `${lp.date} ${String(lp.hour).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
  return `Current local time in Georgia (Asia/Tbilisi, UTC+4): ${wd} ${time}. Interface language: ${lang}. ` +
    (userLocation ? `The user shared their location: lat ${userLocation.lat.toFixed(3)}, lon ${userLocation.lon.toFixed(3)}.` : 'The user has not shared their location.');
}

function logUsage(conversationId: string, owner: string, u: Usage, stop: string) {
  db.prepare(`INSERT INTO assistant_usage(conversation_id, owner, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, rounds, stop, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(conversationId, owner, ASSISTANT_MODEL, u.input, u.output, u.cacheRead, u.cacheWrite, u.rounds, stop, nowIso());
}

/**
 * Run one user turn. Yields events as they happen; the caller forwards them over SSE.
 */
export async function* runTurn(conv: Conversation, userText: string, ctx: ToolCtx): AsyncGenerator<AssistantEvent> {
  const lang = ctx.lang;
  yield { type: 'meta', conversationId: conv.id, model: ASSISTANT_MODEL };
  if (conv.busy) { yield { type: 'error', code: 'in_progress', message: ERR.in_progress[lang] }; return; }
  if (conv.turns >= MAX_TURNS) { yield { type: 'error', code: 'too_long', message: ERR.too_long[lang] }; return; }

  conv.busy = true;
  conv.turns++;
  conv.updatedAt = Date.now();
  // Mid-conversation system note: volatile context without touching the cached prefix.
  conv.messages.push({ role: 'user', content: userText });
  conv.messages.push({ role: 'system', content: contextNote(lang, ctx.userLocation) } as unknown as Anthropic.Beta.BetaMessageParam);

  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, rounds: 0 };
  let stop = 'end_turn';
  let retries = 0;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const stream = getClient().beta.messages.stream({
        model: ASSISTANT_MODEL,
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        cache_control: { type: 'ephemeral' },
        system: [{ type: 'text', text: systemPrompt(), cache_control: { type: 'ephemeral' } }],
        tools: API_TOOLS,
        messages: conv.messages,
      });

      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield { type: 'text', delta: event.delta.text };
      }

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await stream.finalMessage();
        retries = 0;
      } catch (err) {
        // Unparseable streamed tool input or a dropped connection: re-issue this round (history untouched).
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

      // Append the full content (thinking and fallback blocks included) — never edit history.
      conv.messages.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] });

      if (message.stop_reason === 'refusal') { yield { type: 'text', delta: `\n\n${ERR.refusal[lang]}` }; break; }
      if (message.stop_reason === 'pause_turn') continue;
      const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (message.stop_reason !== 'tool_use' || toolUses.length === 0) break;

      // Run all tool calls of this round, then return every result in one user message.
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        const tool = TOOL_BY_NAME.get(tu.name);
        const label = tool?.label[lang] ?? tu.name;
        yield { type: 'tool', name: tu.name, label, status: 'start' };
        if (message.stop_reason !== 'tool_use') { results.push({ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: 'Tool input was truncated.' }); continue; }
        if (!tool) { results.push({ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: `Unknown tool ${tu.name}` }); continue; }
        // Eager input streaming means the server no longer validates inputs: validate here.
        const parsed = tool.schema.safeParse(tu.input);
        if (!parsed.success) {
          results.push({ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: `Invalid input: ${parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}` });
          yield { type: 'tool', name: tu.name, label, status: 'error' };
          continue;
        }
        try {
          const out = await tool.run(parsed.data as never, ctx);
          const ids = locationIdsIn(out);
          if (ids.length) yield { type: 'locations', ids };
          results.push({ type: 'tool_result', tool_use_id: tu.id, content: JSON.stringify(out) });
          yield { type: 'tool', name: tu.name, label, status: 'done' };
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: (e as Error).message.slice(0, 500) });
          yield { type: 'tool', name: tu.name, label, status: 'error' };
        }
      }
      conv.messages.push({ role: 'user', content: results });
      if (round === MAX_TOOL_ROUNDS - 1) stop = 'max_rounds';
    }
    logUsage(conv.id, conv.owner, usage, stop);
    yield { type: 'done', usage, stop };
  } catch (err) {
    let code = 'failed';
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) code = 'not_configured';
    else if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) code = 'busy';
    else if (!(err instanceof Anthropic.APIError) && /credential|api key|apiKey|authentication/i.test(String((err as Error)?.message))) code = 'not_configured';
    console.error('[assistant]', code, (err as Error)?.message);
    // Keep history valid for the next turn (append-only):
    // a system note must be followed by an assistant turn, and a dangling tool_use must be answered.
    const last = conv.messages[conv.messages.length - 1];
    if ((last?.role as string) === 'system') conv.messages.push({ role: 'assistant', content: '(The previous answer was interrupted.)' });
    if (last?.role === 'assistant' && Array.isArray(last.content)) {
      const pending = (last.content as any[]).filter((b) => b.type === 'tool_use');
      if (pending.length) conv.messages.push({ role: 'user', content: pending.map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, is_error: true, content: 'Interrupted.' })) });
    }
    yield { type: 'error', code, message: ERR[code][lang] };
  } finally {
    conv.busy = false;
    conv.updatedAt = Date.now();
  }
}

/** Does this process have something the SDK can authenticate with? (a hint, not a guarantee) */
export function credentialsHint(): boolean {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return true;
  if (process.env.ANTHROPIC_FEDERATION_RULE_ID) return true;
  // `ant auth login` stores profiles here (Windows: %APPDATA%\Anthropic); the SDK reads them automatically.
  const dirs = [join(homedir(), '.config', 'anthropic')];
  if (process.env.APPDATA) dirs.push(join(process.env.APPDATA, 'Anthropic'));
  if (process.env.ANTHROPIC_CONFIG_DIR) dirs.push(process.env.ANTHROPIC_CONFIG_DIR);
  return dirs.some((d) => existsSync(d));
}
