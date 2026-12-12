import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Profile } from '../api';
import { endOfHour, fmtDay, fmtTime, num, scoreColor, scoreLabel } from '../lib/format';
import { useI18n } from '../i18n';
import { Badge } from './LocationPanel';

const TT = { background: '#0f2330', border: '1px solid #24414f', fontSize: 12 };
const AX = { fontSize: 10, fill: '#8aa0ad' };

export function ForecastTab({ p, spName }: { p: Profile; spName: (s: string | null) => string }) {
  const { t, lang, locale } = useI18n();
  const [mode, setMode] = useState<'live' | 'week' | 'extended'>('live');
  const nowIdx = p.hourly.findIndex((h) => h.ts === p.now.ts);

  const live = useMemo(() => p.hourly.map((h) => ({
    t: fmtTime(h.ts), score: Math.round(h.score),
    band: [Math.max(0, h.score - (1 - h.confidence) * 40), Math.min(100, h.score + (1 - h.confidence) * 40)],
    precip: h.precipMm ?? 0, temp: h.tempC, water: h.waterTempC,
  })), [p]);

  const ahead = [3, 6, 12, 24].map((k) => ({ k, h: p.hourly[nowIdx + k] })).filter((x) => x.h);
  const days = mode === 'extended' ? p.daily : p.daily.slice(0, 7);
  const bestDay = days.reduce((m, x) => (x.best > m.best ? x : m), days[0]);

  return (
    <>
      <div className="seg">
        <button className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')}>{t('fc.live')}</button>
        <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>{t('fc.7')}</button>
        <button className={mode === 'extended' ? 'on' : ''} onClick={() => setMode('extended')}>{t('fc.16')}</button>
      </div>

      {mode === 'live' && (
        <>
          <div className="ahead">
            {ahead.map(({ k, h }) => (
              <div key={k} className="ahead-cell" style={{ borderColor: scoreColor(h.score) }}>
                <span>+{k} h</span><b>{Math.round(h.score)}</b><em>{scoreLabel(h.score, lang)}</em>
              </div>
            ))}
          </div>
          <section className="card">
            <h3>{t('fc.hourly')} <Badge kind="fc" text={t('fc.prediction')} /></h3>
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={live} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="t" tick={AX} interval={5} />
                <YAxis yAxisId="s" domain={[0, 100]} tick={AX} />
                <YAxis yAxisId="p" orientation="right" hide domain={[0, 10]} />
                <Tooltip contentStyle={TT} formatter={(val: any, name: string) => (name === 'band' ? [`${Math.round(val[0])}–${Math.round(val[1])}`, t('fc.uncertainty')] : [val, name])} />
                <Area yAxisId="s" dataKey="band" stroke="none" fill="rgba(102,189,99,0.12)" isAnimationActive={false} />
                <Bar yAxisId="p" dataKey="precip" fill="rgba(56,152,255,0.5)" name={t('fc.rain')} isAnimationActive={false} />
                <Line yAxisId="s" dataKey="score" name={t('p.score')} stroke="#a6d96a" strokeWidth={2} dot={false} isAnimationActive={false} />
                {nowIdx >= 0 && <ReferenceLine yAxisId="s" x={live[nowIdx]?.t} stroke="#fff" strokeDasharray="3 3" label={{ value: t('fc.now'), fill: '#fff', fontSize: 10, position: 'top' }} />}
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">{t('fc.bandNote')}</p>
          </section>
          <section className="card">
            <h3>{t('fc.airWater')}</h3>
            <ResponsiveContainer width="100%" height={140}>
              <ComposedChart data={live} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="t" tick={AX} interval={5} />
                <YAxis tick={AX} />
                <Tooltip contentStyle={TT} />
                <Line dataKey="temp" name={t('fc.airC')} stroke="#fdae61" dot={false} isAnimationActive={false} />
                <Line dataKey="water" name={t('fc.waterC')} stroke="#4fc3f7" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </section>
        </>
      )}

      {mode !== 'live' && (
        <>
          <section className="card">
            <h3>{t('fc.daily')} <Badge kind="fc" text={t('fc.forecast')} /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <ComposedChart data={days.map((d) => ({ d: fmtDay(d.date, locale), best: d.best, mean: d.mean, conf: Math.round(d.confidence * 100) }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="d" tick={AX} />
                <YAxis domain={[0, 100]} tick={AX} />
                <Tooltip contentStyle={TT} />
                <Bar dataKey="best" name={t('fc.bestHour')} fill="#66bd63" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line dataKey="mean" name={t('fc.dailyMean')} stroke="#fee08b" dot={false} isAnimationActive={false} />
                <Line dataKey="conf" name={t('fc.confPct')} stroke="#8aa0ad" strokeDasharray="2 3" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </section>
          <div className="day-list">
            {days.map((d, i) => {
              const top = Object.entries(d.species).sort((a, b) => b[1] - a[1]).slice(0, 2);
              return (
                <div key={d.date} className={`day-row ${d.date === bestDay.date ? 'best' : ''} rel-${d.reliability}`}>
                  <div className="day-score" style={{ background: scoreColor(d.best) }}>{d.best}</div>
                  <div className="day-main">
                    <b>{fmtDay(d.date, locale)}{d.date === bestDay.date && <span className="tag">{t('fc.bestDay')}</span>}</b>
                    <span>{d.windows.map((w) => `${fmtTime(w.start)}–${fmtTime(endOfHour(w.end))}`).join(', ')} · {top.map(([s, val]) => `${spName(s)} ${val}`).join(', ')}</span>
                    <em>{t('fc.dayLine', { tmin: num(d.tempMin, 0), tmax: num(d.tempMax, 0), p: num(d.precipMm, 1, '', lang), w: d.windMax.toFixed(0), basis: d.basis })}{i === 0 && d.hoursCovered < 24 ? t('fc.remaining') : ''}</em>
                  </div>
                </div>
              );
            })}
          </div>
          {mode === 'extended' && <p className="fine warn">{t('fc.extendedWarn')}</p>}
        </>
      )}
    </>
  );
}
