import { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, ApiError, type AlertRule, type CompareRow, type LocationSummary, type Meta, type Notification } from '../api';
import { fmtAgo, fmtDay, fmtDayTime } from '../lib/format';
import { useI18n } from '../i18n';
import { useAuth } from '../auth';

const COLORS = ['#4fc3f7', '#fdae61', '#a6d96a', '#f48fb1'];
const TT = { background: '#0f2330', border: '1px solid #24414f', fontSize: 12 };

export function Modal({ title, onClose, children, narrow }: { title: string; onClose: () => void; children: React.ReactNode; narrow?: boolean }) {
  const { t } = useI18n();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={`modal ${narrow ? 'narrow' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <header className="panel-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label={t('p.close')}>✕</button></header>
        <div className="panel-body">{children}</div>
      </div>
    </div>
  );
}

// ── Compare ──────────────────────────────────────────────────────────────────

export function CompareModal({ ids, species, speciesName, onClose, onRemove }: { ids: string[]; species?: string; speciesName?: string; onClose: () => void; onRemove: (id: string) => void }) {
  const { t, locale, lang } = useI18n();
  const [rows, setRows] = useState<CompareRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (ids.length < 2) { setRows(null); return; }
    api.compare(ids, species).then(setRows).catch((e) => setErr(e.message));
  }, [ids.join(','), species, lang]);

  const dates = rows?.[0]?.days.map((d) => d.date) ?? [];
  const data = dates.map((date) => {
    const o: Record<string, any> = { d: fmtDay(date, locale) };
    rows?.forEach((r) => { o[r.name] = r.days.find((x) => x.date === date)?.best ?? null; });
    return o;
  });

  return (
    <Modal title={`${t('cmp.title')}${speciesName ? ` — ${speciesName}` : ''}`} onClose={onClose}>
      {ids.length < 2 && <div className="alert info">{t('cmp.hint')}</div>}
      {err && <div className="alert danger">{err}</div>}
      {rows && (
        <>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="d" tick={{ fontSize: 11, fill: '#8aa0ad' }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8aa0ad' }} />
              <Tooltip contentStyle={TT} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {rows.map((r, i) => <Line key={r.id} dataKey={r.name} stroke={COLORS[i]} strokeWidth={2} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t('cmp.location')}</th><th>{t('cmp.type')}</th>{dates.map((d) => <th key={d}>{fmtDay(d, locale)}</th>)}<th /></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const best = Math.max(...r.days.map((d) => d.best));
                  return (
                    <tr key={r.id}>
                      <td><i className="dot" style={{ background: COLORS[i] }} />{r.name}</td>
                      <td>{t(`wt.${r.waterType}`)}</td>
                      {r.days.map((d) => <td key={d.date} className={d.best === best ? 'hl' : ''}>{d.best}</td>)}
                      <td><button className="link-btn" onClick={() => onRemove(r.id)}>{t('cmp.remove')}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="fine">{t('cmp.note')}</p>
        </>
      )}
    </Modal>
  );
}

// ── Status ───────────────────────────────────────────────────────────────────

export function StatusModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n();
  const [s, setS] = useState<any>(null);
  useEffect(() => { api.status().then(setS); }, []);
  return (
    <Modal title={t('status.title')} onClose={onClose}>
      {!s && <div className="loading">{t('loading')}</div>}
      {s && (
        <>
          <section className="card">
            <h3>{t('st.sources')}</h3>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('st.source')}</th><th>{t('st.domain')}</th><th>{t('st.status')}</th><th>{t('st.lastSuccess')}</th><th>{t('st.license')}</th></tr></thead>
                <tbody>
                  {s.sources.map((x: any) => (
                    <tr key={x.id}>
                      <td title={x.last_error ?? ''}>{x.name}</td><td>{x.domain}</td>
                      <td><span className={`badge st-${x.status}`}>{x.status}</span></td>
                      <td>{fmtAgo(x.last_success_at, t)}</td><td>{x.license}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="fine">{t('st.metNote')}</p>
          </section>
          <section className="card">
            <h3>{t('st.jobs')}</h3>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('st.job')}</th><th>{t('st.status')}</th><th>{t('st.finished')}</th><th>{t('st.detail')}</th></tr></thead>
                <tbody>
                  {s.jobs.map((j: any) => (
                    <tr key={j.id}><td>{j.job}</td><td><span className={`badge st-${j.status === 'ok' ? 'ok' : j.status === 'running' ? 'unknown' : 'down'}`}>{j.status}</span></td>
                      <td>{fmtAgo(j.finished_at, t)}</td><td className="mono">{(j.detail ?? '').slice(0, 90)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card">
            <h3>{t('st.db')}</h3>
            <div className="stat-grid">
              {Object.entries(s.counts).map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b>{String(v)}</b></div>)}
            </div>
            <p className="fine">{s.calibration.message}</p>
            <p className="fine">{t('st.server', { m: s.modelVersion, t: fmtDayTime(s.serverTime, locale), n: s.sseClients })}</p>
          </section>
        </>
      )}
    </Modal>
  );
}

// ── Sign in / register ───────────────────────────────────────────────────────

export function AuthModal({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const { setUser } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = mode === 'login' ? await api.login(email, password) : await api.register(email, password, name, lang);
      setUser(r.user);
      onClose();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'error';
      const key = `au.err.${code}`;
      setErr(t(key) === key ? code : t(key));
    } finally { setBusy(false); }
  }

  return (
    <Modal title={mode === 'login' ? t('au.signIn') : t('au.register')} onClose={onClose} narrow>
      <form className="form" onSubmit={submit}>
        {mode === 'register' && <label>{t('au.name')}<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} autoComplete="nickname" /></label>}
        <label>{t('au.email')}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>{t('au.password')}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : 1}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />{mode === 'register' && <em className="fine">{t('au.pwHint')}</em>}</label>
        {err && <div className="alert danger">{err}</div>}
        <button className="btn" disabled={busy}>{mode === 'login' ? t('au.signIn') : t('au.register')}</button>
        <button type="button" className="link-btn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(null); }}>
          {mode === 'login' ? t('au.toRegister') : t('au.toLogin')}
        </button>
        <p className="fine">{t('au.privacy')}</p>
      </form>
    </Modal>
  );
}

// ── Account ──────────────────────────────────────────────────────────────────

export function AccountModal({ locs, meta, initialTab, onClose, onOpen }: {
  locs: LocationSummary[]; meta: Meta; initialTab?: 'favorites' | 'alerts' | 'reports' | 'notifications';
  onClose: () => void; onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const { user, favorites, toggleFavorite, logout, refresh } = useAuth();
  const [tab, setTab] = useState(initialTab ?? 'favorites');
  const [alerts, setAlerts] = useState<AlertRule[] | null>(null);
  const [reports, setReports] = useState<any[] | null>(null);
  const [notifs, setNotifs] = useState<Notification[] | null>(null);

  useEffect(() => {
    if (tab === 'alerts') api.alerts().then(setAlerts);
    if (tab === 'reports') api.myReports().then(setReports);
    if (tab === 'notifications') api.notifications().then((n) => { setNotifs(n); if (n.some((x) => !x.read)) api.markRead().then(refresh); });
  }, [tab]);

  if (!user) return null;
  const locName = (id: string) => locs.find((l) => l.id === id)?.name ?? id;
  const spName = (id: string | null) => (id ? meta.species.find((s) => s.id === id)?.name ?? id : t('ac.anySpecies'));

  return (
    <Modal title={t('ac.title')} onClose={onClose}>
      <div className="account-head">
        <div><b>{user.displayName}</b><div className="sub">{user.email} · {t('ac.role', { r: t(`role.${user.role}`) })}</div></div>
        <button className="btn ghost small-inline" onClick={async () => { await logout(); onClose(); }}>{t('au.signOut')}</button>
      </div>
      <nav className="tabs">
        {(['favorites', 'alerts', 'reports', 'notifications'] as const).map((k) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(`ac.${k}`)}</button>
        ))}
      </nav>

      {tab === 'favorites' && (
        favorites.size ? (
          <ul className="results">
            {[...favorites].map((id) => (
              <li key={id} onClick={() => { onOpen(id); onClose(); }}>
                <span className="pill star-pill">★</span>
                <div><b>{locName(id)}</b></div>
                <button className="link-btn" onClick={(e) => { e.stopPropagation(); toggleFavorite(id); }}>{t('ac.delete')}</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('ac.noFav')}</p>
      )}

      {tab === 'alerts' && (
        !alerts ? <div className="loading">{t('loading')}</div> : alerts.length ? (
          <ul className="results">
            {alerts.map((a) => (
              <li key={a.id}>
                <span className="pill">≥{a.minScore}</span>
                <div><b>{locName(a.locationId)}</b><span>{spName(a.speciesId)}{a.lastFiredAt ? ` · 🔔 ${fmtAgo(a.lastFiredAt, t)}` : ''}</span></div>
                <button className="link-btn" onClick={async () => { await api.deleteAlert(a.id); setAlerts(alerts.filter((x) => x.id !== a.id)); }}>{t('ac.delete')}</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('ac.noAlerts')}</p>
      )}

      {tab === 'reports' && (
        !reports ? <div className="loading">{t('loading')}</div> : reports.length ? (
          <ul className="results">
            {reports.map((r) => (
              <li key={r.id}>
                <span className={`badge rs-${r.status}`}>{t(`rs.${r.status}`)}</span>
                <div><b>{locName(r.locationId)}</b><span>{fmtDayTime(r.fishedAt, locale)} · {r.caught ? `${spName(r.speciesId)} ×${r.count ?? 1}` : t('mod.blank')}{r.moderationNote ? ` · ${r.moderationNote}` : ''}</span></div>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('ac.noReports')}</p>
      )}

      {tab === 'notifications' && (
        !notifs ? <div className="loading">{t('loading')}</div> : notifs.length ? (
          <ul className="results">
            {notifs.map((n) => (
              <li key={n.id} className={n.read ? '' : 'unread'} onClick={() => { if (n.locationId) { onOpen(n.locationId); onClose(); } }}>
                <span className="pill">🔔</span>
                <div><b>{n.title}</b><span>{n.body} · {fmtAgo(n.createdAt, t)}</span></div>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('ac.noNotif')}</p>
      )}
    </Modal>
  );
}

// ── Moderation & admin ───────────────────────────────────────────────────────

export function ModerationModal({ locs, meta, onClose }: { locs: LocationSummary[]; meta: Meta; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { user, isRole } = useAuth();
  const [tab, setTab] = useState<'pending' | 'verified' | 'rejected' | 'users'>('pending');
  const [rows, setRows] = useState<any[] | null>(null);
  const [users, setUsers] = useState<any[] | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [osmBusy, setOsmBusy] = useState(false);

  const load = () => {
    setRows(null);
    if (tab === 'users') api.users().then(setUsers);
    else api.modReports(tab).then(setRows);
  };
  useEffect(load, [tab]);

  const locName = (id: string) => locs.find((l) => l.id === id)?.name ?? id;
  const spName = (id: string | null) => (id ? meta.species.find((s) => s.id === id)?.name ?? id : '—');

  return (
    <Modal title={t('mod.title')} onClose={onClose}>
      <nav className="tabs">
        {(['pending', 'verified', 'rejected'] as const).map((k) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(`mod.${k}`)}</button>)}
        {isRole('admin') && <button className={tab === 'users' ? 'on' : ''} onClick={() => setTab('users')}>{t('mod.users')}</button>}
      </nav>
      {info && <div className="alert info">{info}</div>}

      {tab !== 'users' && (!rows ? <div className="loading">{t('loading')}</div> : rows.length ? (
        <ul className="mod-list">
          {rows.map((r) => (
            <li key={r.id} className="card">
              <div className="mod-row">
                <div>
                  <b>{locName(r.location_id)}</b> · {fmtDayTime(r.fished_at, locale)}
                  <div className="sub">
                    {r.caught ? `${t('mod.caught')}: ${spName(r.species_id)} ×${r.count ?? 1}` : `${t('mod.blank')} (${spName(r.species_id)})`}
                    {r.technique ? ` · ${r.technique}` : ''}{r.bait ? ` · ${r.bait}` : ''}{r.duration_min ? ` · ${r.duration_min} min` : ''}
                    {r.score_at_time != null ? ` · ${t('mod.scoreThen', { s: Math.round(r.score_at_time) })}` : ''}
                  </div>
                  <div className="sub">{r.reporter ?? t('mod.anonymous')}{r.reporter ? ` · ${t(`role.${r.reporterRole}`)} · ${t('mod.track', { v: r.reporterVerified, r: r.reporterRejected })}` : ''}</div>
                  {r.notes && <p className="sp-text">“{r.notes}”</p>}
                </div>
                {tab === 'pending' && (
                  <div className="mod-actions">
                    <button className="btn" onClick={async () => { const x = await api.moderate(r.id, 'verify'); if (x.promoted) setInfo(t('mod.promoted')); load(); }}>{t('mod.verify')}</button>
                    <button className="btn ghost" onClick={async () => { await api.moderate(r.id, 'reject'); load(); }}>{t('mod.reject')}</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">{t('mod.empty')}</p>)}

      {tab === 'users' && (
        <>
          <div className="btn-row">
            <button className="btn ghost" disabled={osmBusy} onClick={async () => {
              setOsmBusy(true); setInfo(t('mod.osmRunning'));
              try { const r = await api.osmImport(); setInfo(JSON.stringify(r)); } catch (e: any) { setInfo(e.message); }
              setOsmBusy(false);
            }}>{t('mod.osm')}</button>
          </div>
          {!users ? <div className="loading">{t('loading')}</div> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('au.name')}</th><th>{t('au.email')}</th><th>{t('mod.reports')}</th><th /></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.displayName}</td><td>{u.email}</td><td>{u.reports}</td>
                      <td>
                        <select value={u.role} disabled={u.id === user?.id} onChange={async (e) => { await api.setRole(u.id, e.target.value); load(); }}>
                          {['user', 'trusted', 'moderator', 'admin'].map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
