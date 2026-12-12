import { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type CompareRow } from '../api';
import { fmtAgo, fmtDay } from '../lib/format';

const COLORS = ['#4fc3f7', '#fdae61', '#a6d96a', '#f48fb1'];

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="panel-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="panel-body">{children}</div>
      </div>
    </div>
  );
}

export function CompareModal({ ids, species, speciesName, onClose, onRemove }: { ids: string[]; species?: string; speciesName?: string; onClose: () => void; onRemove: (id: string) => void }) {
  const [rows, setRows] = useState<CompareRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (ids.length < 2) { setRows(null); return; }
    api.compare(ids, species).then(setRows).catch((e) => setErr(e.message));
  }, [ids.join(','), species]);

  const dates = rows?.[0]?.days.map((d) => d.date) ?? [];
  const data = dates.map((date) => {
    const o: Record<string, any> = { d: fmtDay(date) };
    rows?.forEach((r) => { o[r.name] = r.days.find((x) => x.date === date)?.best ?? null; });
    return o;
  });

  return (
    <Modal title={`Compare locations${speciesName ? ` — ${speciesName}` : ''}`} onClose={onClose}>
      {ids.length < 2 && <div className="alert info">Add at least two locations with “+ Compare” in a location panel.</div>}
      {err && <div className="alert danger">{err}</div>}
      {rows && (
        <>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="d" tick={{ fontSize: 11, fill: '#8aa0ad' }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8aa0ad' }} />
              <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {rows.map((r, i) => <Line key={r.id} dataKey={r.name} stroke={COLORS[i]} strokeWidth={2} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
          <table className="table">
            <thead><tr><th>Location</th><th>Type</th>{dates.map((d) => <th key={d}>{fmtDay(d).split(' ').slice(0, 2).join(' ')}</th>)}<th /></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const best = Math.max(...r.days.map((d) => d.best));
                return (
                  <tr key={r.id}>
                    <td><i className="dot" style={{ background: COLORS[i] }} />{r.name}</td>
                    <td>{r.waterType.replace('_', ' ')}</td>
                    {r.days.map((d) => <td key={d.date} className={d.best === best ? 'hl' : ''}>{d.best}</td>)}
                    <td><button className="link-btn" onClick={() => onRemove(r.id)}>remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="fine">Daily best-hour Fishing Score from the latest forecast run. Highlighted: each location's best day.</p>
        </>
      )}
    </Modal>
  );
}

export function StatusModal({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<any>(null);
  useEffect(() => { api.status().then(setS); }, []);
  return (
    <Modal title="Data sources & pipeline" onClose={onClose}>
      {!s && <div className="loading">Loading…</div>}
      {s && (
        <>
          <section className="card">
            <h3>Sources</h3>
            <table className="table">
              <thead><tr><th>Source</th><th>Domain</th><th>Status</th><th>Last success</th><th>License</th></tr></thead>
              <tbody>
                {s.sources.map((x: any) => (
                  <tr key={x.id}>
                    <td title={x.last_error ?? ''}>{x.name}</td><td>{x.domain}</td>
                    <td><span className={`badge st-${x.status}`}>{x.status}</span></td>
                    <td>{fmtAgo(x.last_success_at)}</td><td>{x.license}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="fine">MET Norway is a fallback and is only called when Open-Meteo fails, so “unknown” is expected while the primary is healthy.</p>
          </section>
          <section className="card">
            <h3>Jobs</h3>
            <table className="table">
              <thead><tr><th>Job</th><th>Status</th><th>Finished</th><th>Detail</th></tr></thead>
              <tbody>
                {s.jobs.map((j: any) => (
                  <tr key={j.id}><td>{j.job}</td><td><span className={`badge st-${j.status === 'ok' ? 'ok' : j.status === 'running' ? 'unknown' : 'down'}`}>{j.status}</span></td>
                    <td>{fmtAgo(j.finished_at)}</td><td className="mono">{(j.detail ?? '').slice(0, 90)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <h3>Database</h3>
            <div className="stat-grid">
              {Object.entries(s.counts).map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b>{String(v)}</b></div>)}
            </div>
            <p className="fine">{s.calibration.message}</p>
            <p className="fine">Model {s.modelVersion} · server time {new Date(s.serverTime).toLocaleString('en-GB', { timeZone: 'Asia/Tbilisi' })} · {s.sseClients} live client(s)</p>
          </section>
        </>
      )}
    </Modal>
  );
}
