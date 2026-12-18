import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import type { LocationSummary } from '../api';

interface ToolStep { name: string; label: string; status: 'start' | 'done' | 'error' }
interface Msg { role: 'user' | 'assistant'; text: string; tools: ToolStep[]; locations: string[]; error?: string; streaming?: boolean }

interface Props {
  locs: LocationSummary[];
  me: { lat: number; lon: number } | null;
  onShowLocation: (id: string) => void;
  onClose: () => void;
}

// ── Minimal, safe Markdown → React (bold, italic, code, lists, paragraphs) ──
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) out.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => { if (para.length) { blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>); para = []; } };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/), num = line.match(/^\s*\d+[.)]\s+(.*)$/), head = line.match(/^#{1,4}\s+(.*)$/);
    if (bullet || num) {
      flushPara();
      const ordered = !!num;
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push((bullet ?? num)![1]);
    } else if (head) { flushPara(); flushList(); blocks.push(<p key={blocks.length}><strong>{inline(head[1])}</strong></p>); }
    else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line.trim()); }
  }
  flushPara(); flushList();
  return <>{blocks}</>;
}

const SUGGESTIONS: Record<string, string[]> = {
  en: [
    'Where should I fish tomorrow morning?',
    'Which lake gives the best chance for carp this week?',
    'Is today good for trout near Borjomi?',
    'What bait should I use at Tbilisi Sea right now?',
    'Compare Paravani, Tabatskuri and Tsalka for this weekend',
    'Where can I fish within 50 km of me?',
  ],
  ka: [
    'სად ვითევზაო ხვალ დილით?',
    'რომელ ტბაზეა ამ კვირაში კობრის დაჭერის საუკეთესო შანსი?',
    'დღეს კარგი დღეა კალმახისთვის ბორჯომთან?',
    'რა სატყუარა გამოვიყენო ახლა თბილისის ზღვაზე?',
    'შეადარე ფარავანი, ტაბაწყური და წალკა ამ შაბათ-კვირისთვის',
    'სად შემიძლია ვითევზაო ჩემგან 50 კმ-ის რადიუსში?',
  ],
};

export function AssistantPanel({ locs, me, onShowLocation, onClose }: Props) {
  const { t, lang } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [convId, setConvId] = useState<string | null>(null);
  const [shareLoc, setShareLoc] = useState(true);
  const [status, setStatus] = useState<{ credentialsDetected: boolean; limitPerHour: number; usedThisHour: number; model: string; providerName: string; freeTierDataUse: boolean } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => { fetch('/api/assistant/status').then((r) => r.json()).then(setStatus).catch(() => {}); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const locName = (id: string) => locs.find((l) => l.id === id)?.name ?? id;
  const patchLast = (fn: (m: Msg) => Msg) => setMsgs((all) => all.map((m, i) => (i === all.length - 1 ? fn(m) : m)));

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput('');
    setBusy(true);
    setMsgs((all) => [...all, { role: 'user', text: q, tools: [], locations: [] }, { role: 'assistant', text: '', tools: [], locations: [], streaming: true }]);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: ctrl.signal,
        body: JSON.stringify({ message: q, lang, conversationId: convId ?? undefined, location: shareLoc && me ? me : undefined }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        patchLast((m) => ({ ...m, error: j.error ?? `HTTP ${res.status}`, streaming: false }));
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const data = chunk.split('\n').find((l) => l.startsWith('data: '));
          if (!data) continue;
          const e = JSON.parse(data.slice(6));
          if (e.type === 'meta') setConvId(e.conversationId);
          else if (e.type === 'text') patchLast((m) => ({ ...m, text: m.text + e.delta }));
          else if (e.type === 'tool') patchLast((m) => {
            const tools = [...m.tools];
            const i = tools.findIndex((x) => x.name === e.name && x.status === 'start');
            if (e.status === 'start' || i < 0) tools.push({ name: e.name, label: e.label, status: e.status });
            else tools[i] = { ...tools[i], status: e.status };
            return { ...m, tools };
          });
          else if (e.type === 'locations') patchLast((m) => ({ ...m, locations: [...new Set([...m.locations, ...e.ids])] }));
          else if (e.type === 'error') patchLast((m) => ({ ...m, error: e.message }));
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') patchLast((m) => ({ ...m, error: t('as.failed') }));
    } finally {
      patchLast((m) => ({ ...m, streaming: false }));
      setBusy(false);
      fetch('/api/assistant/status').then((r) => r.json()).then(setStatus).catch(() => {});
    }
  }

  const reset = () => { abortRef.current?.abort(); setMsgs([]); setConvId(null); setBusy(false); };

  return (
    <aside className="panel assistant" aria-label={t('as.title')}>
      <header className="panel-head">
        <div>
          <h2>🎣 {t('as.title')}</h2>
          <div className="sub">{t('as.subtitle')}</div>
        </div>
        <div className="head-actions">
          {msgs.length > 0 && <button className="chip sm" onClick={reset}>{t('as.new')}</button>}
          <button className="icon-btn" onClick={onClose} aria-label={t('p.close')}>✕</button>
        </div>
      </header>

      <div className="panel-body chat">
        {status && !status.credentialsDetected && <div className="alert">{t('as.notConfigured')}</div>}
        {msgs.length === 0 && (
          <div className="chat-empty">
            <p className="fine">{t('as.intro')}</p>
            <div className="suggestions">
              {SUGGESTIONS[lang].map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.role === 'assistant' && m.tools.length > 0 && (
              <div className="tool-steps">
                {m.tools.map((s, k) => <span key={k} className={`tool-step ${s.status}`}>{s.status === 'start' ? '⏳' : s.status === 'done' ? '✓' : '⚠'} {s.label}</span>)}
              </div>
            )}
            {m.role === 'assistant' ? <div className="md"><Markdown text={m.text} />{m.streaming && !m.text && <span className="typing">{t('as.thinking')}</span>}{m.streaming && m.text && <span className="cursor">▍</span>}</div> : <p>{m.text}</p>}
            {m.error && <div className="alert danger small">{m.error}</div>}
            {m.role === 'assistant' && !m.streaming && m.locations.length > 0 && (
              <div className="loc-chips">
                {m.locations.slice(0, 6).map((id) => <button key={id} className="chip sm" onClick={() => onShowLocation(id)}>📍 {locName(id)}</button>)}
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea value={input} rows={2} maxLength={2000} placeholder={t('as.placeholder')} disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <button className="btn" disabled={busy || !input.trim()}>{t('as.send')}</button>
      </form>
      <div className="chat-foot fine">
        {me ? (
          <label className="check"><input type="checkbox" checked={shareLoc} onChange={(e) => setShareLoc(e.target.checked)} />{t('as.shareLocation')}</label>
        ) : <span>{t('as.noLocation')}</span>}
        <span>{t('as.disclaimer', { model: status?.model ?? 'AI' })}{status ? ` · ${status.usedThisHour}/${status.limitPerHour}` : ''}</span>
        {status?.freeTierDataUse && <span className="privacy">🔒 {t('as.privacyFree', { provider: status.providerName })}</span>}
      </div>
    </aside>
  );
}

export { Fragment };
