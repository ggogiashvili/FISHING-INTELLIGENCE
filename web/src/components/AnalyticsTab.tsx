import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type Analytics, type Meta } from '../api';
import { fmtDay, scoreColor } from '../lib/format';
import { Badge } from './LocationPanel';

const monthName = (m: string) => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);

export function AnalyticsTab({ id, meta }: { id: string; meta: Meta }) {
  const [a, setA] = useState<Analytics | null>(null);
  const [view, setView] = useState<'month' | 'year'>('month');
  const [month, setMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api.analytics(id).then(setA).catch((e) => setErr(e.message)); }, [id]);

  const months = useMemo(() => a?.monthly.map((m) => m.month) ?? [], [a]);
  const md = useMemo(() => a?.daily.filter((d) => d.date.startsWith(month)) ?? [], [a, month]);
  const prevMonth = useMemo(() => {
    const d = new Date(month + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  }, [month]);
  const lastYearMonth = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

  if (err) return <div className="alert">{err}</div>;
  if (!a) return <div className="loading">Loading history…</div>;
  if (!a.daily.length) return <div className="alert">No history yet — the hindcast job runs shortly after the server starts.</div>;

  const spName = (s: string) => meta.species.find((x) => x.id === s)?.nameEn ?? s;
  const mStat = (m: string) => a.monthly.find((x) => x.month === m);
  const cur = mStat(month), prev = mStat(prevMonth), ly = mStat(lastYearMonth);
  const sorted = [...md].sort((x, y) => y.best - x.best);
  const speciesIds = Object.keys(a.monthly.at(-1)?.species ?? {});

  return (
    <>
      <div className="alert info">{a.notice}</div>
      <div className="seg">
        <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Monthly</button>
        <button className={view === 'year' ? 'on' : ''} onClick={() => setView('year')}>Yearly</button>
        <a className="btn ghost small" href={`/api/locations/${id}/export.csv`} download>Download CSV</a>
      </div>

      {view === 'month' && (
        <>
          <select className="select" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.slice().reverse().map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
          <div className="ahead">
            <div className="ahead-cell"><span>Avg score</span><b>{cur?.meanScore ?? '—'}</b><em>daily mean</em></div>
            <div className="ahead-cell"><span>vs prev. month</span><b>{cur?.meanScore != null && prev?.meanScore != null ? `${cur.meanScore - prev.meanScore >= 0 ? '+' : ''}${(cur.meanScore - prev.meanScore).toFixed(1)}` : '—'}</b><em>{prev ? monthName(prevMonth) : 'no data'}</em></div>
            <div className="ahead-cell"><span>vs last year</span><b>{cur?.meanScore != null && ly?.meanScore != null ? `${cur.meanScore - ly.meanScore >= 0 ? '+' : ''}${(cur.meanScore - ly.meanScore).toFixed(1)}` : '—'}</b><em>{ly ? 'same month' : 'not enough history'}</em></div>
            <div className="ahead-cell"><span>Air temp</span><b>{cur?.tempC ?? '—'}°</b><em>{cur?.precipMm ?? 0} mm rain</em></div>
          </div>
          <section className="card">
            <h3>Daily best score <Badge kind="hist" text="hindcast" /> <Badge kind="fc" text="forecast" /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <ComposedChart data={md.map((d) => ({ d: d.date.slice(8), best: d.best, mean: d.mean, kind: d.kind }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="d" tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
                <Bar dataKey="best" isAnimationActive={false} radius={[3, 3, 0, 0]}>
                  {md.map((d) => <Cell key={d.date} fill={scoreColor(d.best)} fillOpacity={d.kind === 'forecast' ? 0.45 : 0.9} />)}
                </Bar>
                <Line dataKey="mean" stroke="#e0e6ea" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">Solid bars: hindcast · faded bars: forecast · line: daily mean.</p>
          </section>
          <section className="two-col">
            <div className="card"><h3>Best dates</h3><ul className="factors pos">{sorted.slice(0, 3).map((d) => <li key={d.date}>{fmtDay(d.date)} — {d.best} (peak ~{String(d.bestHour ?? 0).padStart(2, '0')}:00)</li>)}</ul></div>
            <div className="card"><h3>Worst dates</h3><ul className="factors neg">{sorted.slice(-3).reverse().map((d) => <li key={d.date}>{fmtDay(d.date)} — {d.best}</li>)}</ul></div>
          </section>
          <section className="card">
            <h3>Species activity this month</h3>
            {Object.entries(cur?.species ?? {}).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).map(([s, v]) => (
              <div key={s} className="hbar"><span>{spName(s)}</span><div><i style={{ width: `${v ?? 0}%`, background: scoreColor(v) }} /></div><b>{v ?? '—'}</b></div>
            ))}
          </section>
        </>
      )}

      {view === 'year' && (
        <>
          <section className="card">
            <h3>Monthly average score <Badge kind="hist" text="hindcast + forecast" /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={a.monthly.map((m) => ({ m: m.month.slice(2), score: m.meanScore, best: m.meanBest }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
                <Bar dataKey="best" name="avg daily best" isAnimationActive={false} radius={[3, 3, 0, 0]}>
                  {a.monthly.map((m) => <Cell key={m.month} fill={scoreColor(m.meanBest)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <p className="fine">Best months: {[...a.monthly].filter((m) => m.days >= 20).sort((x, y) => (y.meanBest ?? 0) - (x.meanBest ?? 0)).slice(0, 3).map((m) => monthName(m.month)).join(', ')}.</p>
          </section>
          <section className="card">
            <h3>Species activity by month</h3>
            <div className="heat-grid" style={{ gridTemplateColumns: `110px repeat(${a.monthly.length}, 1fr)` }}>
              <span />
              {a.monthly.map((m) => <span key={m.month} className="hg-h">{m.month.slice(5)}</span>)}
              {speciesIds.map((s) => (
                <Row key={s} label={spName(s)} cells={a.monthly.map((m) => m.species[s] ?? null)} />
              ))}
            </div>
          </section>
          <section className="card">
            <h3>Weather influence</h3>
            <ResponsiveContainer width="100%" height={160}>
              <ComposedChart data={a.monthly.map((m) => ({ m: m.month.slice(2), temp: m.tempC, rain: m.precipMm, score: m.meanScore }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis yAxisId="l" tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis yAxisId="r" orientation="right" hide />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
                <Bar yAxisId="r" dataKey="rain" name="rain mm" fill="rgba(56,152,255,0.45)" isAnimationActive={false} />
                <Line yAxisId="l" dataKey="temp" name="air °C" stroke="#fdae61" dot={false} isAnimationActive={false} />
                <Line yAxisId="l" dataKey="score" name="avg score" stroke="#a6d96a" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">Year-over-year comparison becomes available once more than 12 months of history are stored.</p>
          </section>
        </>
      )}
    </>
  );
}

function Row({ label, cells }: { label: string; cells: (number | null)[] }) {
  return (
    <>
      <span className="hg-l">{label}</span>
      {cells.map((v, i) => <span key={i} className="hg-c" style={{ background: v == null ? 'transparent' : scoreColor(v), opacity: v == null ? 1 : 0.35 + (v / 100) * 0.65 }} title={v == null ? '' : String(v)} />)}
    </>
  );
}

export { avg };
