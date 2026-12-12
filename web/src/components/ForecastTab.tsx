import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Profile } from '../api';
import { fmtDay, fmtTime, num, scoreColor, scoreLabel } from '../lib/format';
import { Badge } from './LocationPanel';

export function ForecastTab({ p, spName }: { p: Profile; spName: (s: string | null) => string }) {
  const [mode, setMode] = useState<'live' | 'week' | 'extended'>('live');
  const nowTs = p.now.ts;
  const nowIdx = p.hourly.findIndex((h) => h.ts === nowTs);

  const live = useMemo(() => p.hourly.map((h) => ({
    t: fmtTime(h.ts), ts: h.ts, score: Math.round(h.score),
    band: [Math.max(0, h.score - (1 - h.confidence) * 40), Math.min(100, h.score + (1 - h.confidence) * 40)],
    precip: h.precipMm ?? 0, temp: h.tempC, water: h.waterTempC,
  })), [p]);

  const ahead = [3, 6, 12, 24].map((k) => ({ k, h: p.hourly[nowIdx + k] })).filter((x) => x.h);
  const days = mode === 'extended' ? p.daily : p.daily.slice(0, 7);

  return (
    <>
      <div className="seg">
        <button className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')}>Live (48 h)</button>
        <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>7 days</button>
        <button className={mode === 'extended' ? 'on' : ''} onClick={() => setMode('extended')}>16 days</button>
      </div>

      {mode === 'live' && (
        <>
          <div className="ahead">
            {ahead.map(({ k, h }) => (
              <div key={k} className="ahead-cell" style={{ borderColor: scoreColor(h.score) }}>
                <span>+{k} h</span><b>{Math.round(h.score)}</b><em>{scoreLabel(h.score)}</em>
              </div>
            ))}
          </div>
          <section className="card">
            <h3>Hourly Fishing Score <Badge kind="fc" text="forecast-based prediction" /></h3>
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={live} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#8aa0ad' }} interval={5} />
                <YAxis yAxisId="s" domain={[0, 100]} tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis yAxisId="p" orientation="right" hide domain={[0, 10]} />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }}
                  formatter={(v: any, n: string) => (n === 'band' ? [`${Math.round(v[0])}–${Math.round(v[1])}`, 'uncertainty'] : [v, n])} />
                <Area yAxisId="s" dataKey="band" stroke="none" fill="rgba(102,189,99,0.12)" isAnimationActive={false} />
                <Bar yAxisId="p" dataKey="precip" fill="rgba(56,152,255,0.5)" name="rain mm" isAnimationActive={false} />
                <Line yAxisId="s" dataKey="score" stroke="#a6d96a" strokeWidth={2} dot={false} isAnimationActive={false} />
                {nowIdx >= 0 && <ReferenceLine yAxisId="s" x={live[nowIdx]?.t} stroke="#fff" strokeDasharray="3 3" label={{ value: 'now', fill: '#fff', fontSize: 10, position: 'top' }} />}
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">Shaded band widens as confidence drops. Hours before “now” use analysis data; later hours are model predictions from weather forecasts.</p>
          </section>
          <section className="card">
            <h3>Air vs. modeled water temperature</h3>
            <ResponsiveContainer width="100%" height={140}>
              <ComposedChart data={live} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#8aa0ad' }} interval={5} />
                <YAxis tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
                <Line dataKey="temp" name="air °C" stroke="#fdae61" dot={false} isAnimationActive={false} />
                <Line dataKey="water" name="water °C (modeled)" stroke="#4fc3f7" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </section>
        </>
      )}

      {mode !== 'live' && (
        <>
          <section className="card">
            <h3>Daily best & average score <Badge kind="fc" text="forecast" /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <ComposedChart data={days.map((d) => ({ d: fmtDay(d.date), best: d.best, mean: d.mean, conf: Math.round(d.confidence * 100) }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="d" tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#8aa0ad' }} />
                <Tooltip contentStyle={{ background: '#0f2330', border: '1px solid #24414f', fontSize: 12 }} />
                <Bar dataKey="best" name="best hour" fill="#66bd63" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line dataKey="mean" name="daily mean" stroke="#fee08b" dot={false} isAnimationActive={false} />
                <Line dataKey="conf" name="confidence %" stroke="#8aa0ad" strokeDasharray="2 3" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </section>
          <div className="day-list">
            {days.map((d, i) => {
              const top = Object.entries(d.species).sort((a, b) => b[1] - a[1]).slice(0, 2);
              const bestDay = days.reduce((m, x) => (x.best > m.best ? x : m), days[0]);
              return (
                <div key={d.date} className={`day-row ${d.date === bestDay.date ? 'best' : ''}`}>
                  <div className="day-score" style={{ background: scoreColor(d.best) }}>{d.best}</div>
                  <div className="day-main">
                    <b>{fmtDay(d.date)}{d.date === bestDay.date && <span className="tag">best day</span>}</b>
                    <span>{d.windows.map((w) => `${fmtTime(w.start)}–${fmtTime(new Date(Date.parse(w.end) + 3600_000).toISOString())}`).join(', ')} · {top.map(([s, v]) => `${spName(s)} ${v}`).join(', ')}</span>
                    <em>{num(d.tempMin, 0)}…{num(d.tempMax, 0)}°C · rain {d.precipMm} mm · wind ≤{d.windMax.toFixed(0)} m/s · {d.basis}{i === 0 && d.hoursCovered < 24 ? ' · remaining hours' : ''}</em>
                  </div>
                </div>
              );
            })}
          </div>
          {mode === 'extended' && <p className="fine warn">Days 8–16 rely on extended-range weather forecasts and should be treated as indicative only.</p>}
        </>
      )}
    </>
  );
}
