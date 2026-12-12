import { useState } from 'react';
import { api, type Profile } from '../api';

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function ReportTab({ p }: { p: Profile }) {
  const [form, setForm] = useState({
    fishedAt: localInput(new Date()), durationMin: 120, caught: true, speciesId: p.species[0]?.id ?? '',
    count: 1, technique: '', bait: '', notes: '',
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const techniques = [...new Set(p.species.flatMap((s) => s.allTechniques))];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await api.report({
        locationId: p.location.id, fishedAt: new Date(form.fishedAt).toISOString(), durationMin: Number(form.durationMin),
        caught: form.caught, speciesId: form.caught ? form.speciesId || undefined : form.speciesId || undefined,
        count: form.caught ? Number(form.count) : 0, technique: form.technique, bait: form.bait, notes: form.notes,
      });
      setMsg({ ok: true, text: r.message });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally { setBusy(false); }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>Report a fishing trip</h3>
      <p className="fine">Blank trips matter as much as catches: both are needed to calibrate a real catch probability. Reports are stored with the score that was shown at that time.</p>
      <label>When did you fish?<input type="datetime-local" value={form.fishedAt} onChange={(e) => set('fishedAt', e.target.value)} required /></label>
      <label>Duration (minutes)<input type="number" min={10} max={1440} value={form.durationMin} onChange={(e) => set('durationMin', e.target.value)} /></label>
      <div className="seg">
        <button type="button" className={form.caught ? 'on' : ''} onClick={() => set('caught', true)}>Caught fish</button>
        <button type="button" className={!form.caught ? 'on' : ''} onClick={() => set('caught', false)}>No catch</button>
      </div>
      <label>{form.caught ? 'Species caught' : 'Target species'}
        <select value={form.speciesId} onChange={(e) => set('speciesId', e.target.value)}>
          <option value="">Not sure</option>
          {p.species.map((s) => <option key={s.id} value={s.id}>{s.nameEn} ({s.nameKa})</option>)}
        </select>
      </label>
      {form.caught && <label>How many?<input type="number" min={1} max={500} value={form.count} onChange={(e) => set('count', e.target.value)} /></label>}
      <label>Technique
        <select value={form.technique} onChange={(e) => set('technique', e.target.value)}>
          <option value="">—</option>
          {techniques.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <label>Bait / lure<input value={form.bait} maxLength={80} onChange={(e) => set('bait', e.target.value)} placeholder="e.g. sweetcorn, spinner #2" /></label>
      <label>Notes<textarea value={form.notes} maxLength={1000} rows={3} onChange={(e) => set('notes', e.target.value)} placeholder="Water clarity, depth, where on the shore…" /></label>
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Submit report'}</button>
      {msg && <div className={`alert ${msg.ok ? 'info' : 'danger'}`}>{msg.text}</div>}
    </form>
  );
}
