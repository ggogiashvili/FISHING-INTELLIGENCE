import { useState } from 'react';
import { api, type Profile } from '../api';
import { useI18n } from '../i18n';
import { useAuth } from '../auth';

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function ReportTab({ p }: { p: Profile }) {
  const { t } = useI18n();
  const { user } = useAuth();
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
        caught: form.caught, speciesId: form.speciesId || undefined,
        count: form.caught ? Number(form.count) : 0, technique: form.technique, bait: form.bait, notes: form.notes,
      });
      setMsg({ ok: true, text: r.message });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally { setBusy(false); }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>{t('rp.title')}</h3>
      <p className="fine">{t('rp.note')}</p>
      {!user && <p className="fine">{t('rp.trust')}</p>}
      <label>{t('rp.when')}<input type="datetime-local" value={form.fishedAt} onChange={(e) => set('fishedAt', e.target.value)} required /></label>
      <label>{t('rp.duration')}<input type="number" min={10} max={1440} value={form.durationMin} onChange={(e) => set('durationMin', e.target.value)} /></label>
      <div className="seg">
        <button type="button" className={form.caught ? 'on' : ''} onClick={() => set('caught', true)}>{t('rp.caught')}</button>
        <button type="button" className={!form.caught ? 'on' : ''} onClick={() => set('caught', false)}>{t('rp.noCatch')}</button>
      </div>
      <label>{form.caught ? t('rp.spCaught') : t('rp.spTarget')}
        <select value={form.speciesId} onChange={(e) => set('speciesId', e.target.value)}>
          <option value="">{t('rp.notSure')}</option>
          {p.species.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {form.caught && <label>{t('rp.howMany')}<input type="number" min={1} max={500} value={form.count} onChange={(e) => set('count', e.target.value)} /></label>}
      <label>{t('p.technique')}
        <select value={form.technique} onChange={(e) => set('technique', e.target.value)}>
          <option value="">—</option>
          {techniques.map((x) => <option key={x}>{x}</option>)}
        </select>
      </label>
      <label>{t('rp.bait')}<input value={form.bait} maxLength={80} onChange={(e) => set('bait', e.target.value)} placeholder={t('rp.baitPh')} /></label>
      <label>{t('rp.notes')}<textarea value={form.notes} maxLength={1000} rows={3} onChange={(e) => set('notes', e.target.value)} placeholder={t('rp.notesPh')} /></label>
      <button className="btn" disabled={busy}>{busy ? t('rp.sending') : t('rp.submit')}</button>
      {msg && <div className={`alert ${msg.ok ? 'info' : 'danger'}`}>{msg.text}</div>}
    </form>
  );
}
