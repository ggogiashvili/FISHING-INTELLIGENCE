import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type Analytics, type Meta } from '../api';
import { fmtDay, fmtMonth, scoreColor } from '../lib/format';
import { useI18n } from '../i18n';
import { Badge } from './LocationPanel';

const TT = { background: '#0f2330', border: '1px solid #24414f', fontSize: 12 };
const AX = { fontSize: 10, fill: '#8aa0ad' };

export function AnalyticsTab({ id, meta }: { id: string; meta: Meta }) {
  const { t, locale, lang } = useI18n();
  const [a, setA] = useState<Analytics | null>(null);
  const [view, setView] = useState<'month' | 'year'>('month');
  const [month, setMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api.analytics(id).then(setA).catch((e) => setErr(e.message)); }, [id, lang]);

  const months = useMemo(() => a?.monthly.map((m) => m.month) ?? [], [a]);
  const md = useMemo(() => a?.daily.filter((d) => d.date.startsWith(month)) ?? [], [a, month]);
  const prevMonth = useMemo(() => {
    const d = new Date(month + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  }, [month]);
  const lastYearMonth = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

  if (err) return <div className="alert">{err}</div>;
  if (!a) return <div className="loading">{t('an.loading')}</div>;
  if (!a.daily.length) return <div className="alert">{t('an.none')}</div>;

  const spName = (s: string) => meta.species.find((x) => x.id === s)?.name ?? s;
  const mStat = (m: string) => a.monthly.find((x) => x.month === m);
  const cur = mStat(month), prev = mStat(prevMonth), ly = mStat(lastYearMonth);
  const sorted = [...md].sort((x, y) => y.best - x.best);
  const speciesIds = Object.keys(a.monthly.at(-1)?.species ?? {});
  const delta = (x?: number | null, y?: number | null) => (x != null && y != null ? `${x - y >= 0 ? '+' : ''}${(x - y).toFixed(1)}` : '—');

  return (
    <>
      <div className="alert info">{a.notice}</div>
      <div className="seg">
        <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>{t('an.monthly')}</button>
        <button className={view === 'year' ? 'on' : ''} onClick={() => setView('year')}>{t('an.yearly')}</button>
        <a className="btn ghost small" href={`/api/locations/${id}/export.csv`} download>{t('an.csv')}</a>
      </div>

      {view === 'month' && (
        <>
          <select className="select" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.slice().reverse().map((m) => <option key={m} value={m}>{fmtMonth(m, locale)}</option>)}
          </select>
          <div className="ahead">
            <div className="ahead-cell"><span>{t('an.avg')}</span><b>{cur?.meanScore ?? '—'}</b><em>{t('an.dailyMean')}</em></div>
            <div className="ahead-cell"><span>{t('an.vsPrev')}</span><b>{delta(cur?.meanScore, prev?.meanScore)}</b><em>{prev ? fmtMonth(prevMonth, locale) : t('an.noData')}</em></div>
            <div className="ahead-cell"><span>{t('an.vsLY')}</span><b>{delta(cur?.meanScore, ly?.meanScore)}</b><em>{ly ? t('an.sameMonth') : t('an.notEnough')}</em></div>
            <div className="ahead-cell"><span>{t('an.air')}</span><b>{cur?.tempC ?? '—'}°</b><em>{t('an.rain', { p: cur?.precipMm ?? 0 })}</em></div>
          </div>
          <section className="card">
            <h3>{t('an.dailyBest')} <Badge kind="hist" text={t('an.hindcast')} /> <Badge kind="fc" text={t('fc.forecast')} /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <ComposedChart data={md.map((d) => ({ d: d.date.slice(8), best: d.best, mean: d.mean }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="d" tick={AX} />
                <YAxis domain={[0, 100]} tick={AX} />
                <Tooltip contentStyle={TT} />
                <Bar dataKey="best" name={t('fc.bestHour')} isAnimationActive={false} radius={[3, 3, 0, 0]}>
                  {md.map((d) => <Cell key={d.date} fill={scoreColor(d.best)} fillOpacity={d.kind === 'forecast' ? 0.45 : 0.9} />)}
                </Bar>
                <Line dataKey="mean" name={t('fc.dailyMean')} stroke="#e0e6ea" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">{t('an.barsNote')}</p>
          </section>
          <section className="two-col">
            <div className="card"><h3>{t('an.best')}</h3><ul className="factors pos">{sorted.slice(0, 3).map((d) => <li key={d.date}>{fmtDay(d.date, locale)} — {d.best} ({t('an.peak', { h: `${String(d.bestHour ?? 0).padStart(2, '0')}:00` })})</li>)}</ul></div>
            <div className="card"><h3>{t('an.worst')}</h3><ul className="factors neg">{sorted.slice(-3).reverse().map((d) => <li key={d.date}>{fmtDay(d.date, locale)} — {d.best}</li>)}</ul></div>
          </section>
          <section className="card">
            <h3>{t('an.spMonth')}</h3>
            {Object.entries(cur?.species ?? {}).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).map(([s, val]) => (
              <div key={s} className="hbar"><span>{spName(s)}</span><div><i style={{ width: `${val ?? 0}%`, background: scoreColor(val) }} /></div><b>{val ?? '—'}</b></div>
            ))}
          </section>
        </>
      )}

      {view === 'year' && (
        <>
          <section className="card">
            <h3>{t('an.monthlyAvg')} <Badge kind="hist" text={t('an.hindFc')} /></h3>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={a.monthly.map((m) => ({ m: m.month.slice(2), best: m.meanBest }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="m" tick={AX} />
                <YAxis domain={[0, 100]} tick={AX} />
                <Tooltip contentStyle={TT} />
                <Bar dataKey="best" name={t('an.avgDailyBest')} isAnimationActive={false} radius={[3, 3, 0, 0]}>
                  {a.monthly.map((m) => <Cell key={m.month} fill={scoreColor(m.meanBest)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <p className="fine">{t('an.bestMonths', { m: [...a.monthly].filter((m) => m.days >= 20).sort((x, y) => (y.meanBest ?? 0) - (x.meanBest ?? 0)).slice(0, 3).map((m) => fmtMonth(m.month, locale)).join(', ') })}</p>
          </section>
          <section className="card">
            <h3>{t('an.spByMonth')}</h3>
            <div className="heat-grid" style={{ gridTemplateColumns: `120px repeat(${a.monthly.length}, 1fr)` }}>
              <span />
              {a.monthly.map((m) => <span key={m.month} className="hg-h">{m.month.slice(5)}</span>)}
              {speciesIds.map((s) => (
                <Row key={s} label={spName(s)} cells={a.monthly.map((m) => m.species[s] ?? null)} />
              ))}
            </div>
          </section>
          <section className="card">
            <h3>{t('an.weather')}</h3>
            <ResponsiveContainer width="100%" height={160}>
              <ComposedChart data={a.monthly.map((m) => ({ m: m.month.slice(2), temp: m.tempC, rain: m.precipMm, score: m.meanScore }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="m" tick={AX} />
                <YAxis yAxisId="l" tick={AX} />
                <YAxis yAxisId="r" orientation="right" hide />
                <Tooltip contentStyle={TT} />
                <Bar yAxisId="r" dataKey="rain" name={t('fc.rain')} fill="rgba(56,152,255,0.45)" isAnimationActive={false} />
                <Line yAxisId="l" dataKey="temp" name={t('fc.airC')} stroke="#fdae61" dot={false} isAnimationActive={false} />
                <Line yAxisId="l" dataKey="score" name={t('an.avgScore')} stroke="#a6d96a" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="fine">{t('an.yoy')}</p>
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
