import { useEffect, useState } from 'react';
import { api, type Meta, type Profile } from '../api';
import { fmtAgo, fmtTime, num, scoreColor, weatherKey, windDir } from '../lib/format';
import { useI18n } from '../i18n';
import { useAuth } from '../auth';
import { ForecastTab } from './ForecastTab';
import { SpeciesTab } from './SpeciesTab';
import { AnalyticsTab } from './AnalyticsTab';
import { ReportTab } from './ReportTab';

type Tab = 'now' | 'forecast' | 'species' | 'analytics' | 'report';

interface Props {
  id: string;
  meta: Meta;
  species?: string;
  refreshKey: number;
  distanceKm: number | null;
  inCompare: boolean;
  onToggleCompare: () => void;
  onClose: () => void;
  onNeedLogin: () => void;
}

export function LocationPanel({ id, meta, species, refreshKey, distanceKm, inCompare, onToggleCompare, onClose, onNeedLogin }: Props) {
  const { t, v, lang } = useI18n();
  const { user, favorites, toggleFavorite } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('now');

  useEffect(() => {
    let alive = true;
    setErr(null);
    api.profile(id, species).then((d) => alive && setP(d)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [id, species, refreshKey, lang]);

  useEffect(() => { setTab('now'); setP(null); }, [id]);

  const spName = (sid: string | null) => meta.species.find((s) => s.id === sid)?.name ?? sid ?? '—';
  const fav = favorites.has(id);

  return (
    <aside className="panel" aria-label={p?.location.name}>
      <header className="panel-head">
        <div>
          <h2>{p?.location.name ?? '…'}</h2>
          {p && <div className="sub">{lang === 'ka' ? p.location.nameEn : p.location.nameKa} · {t(`wt.${p.location.waterType}`)} · {v(p.location.region)}{distanceKm != null ? ` · ${t('p.kmAway', { km: distanceKm.toFixed(0) })}` : ''}</div>}
        </div>
        <div className="head-actions">
          <button className={`icon-btn star ${fav ? 'on' : ''}`} onClick={() => (user ? toggleFavorite(id) : onNeedLogin())}
            title={user ? t(fav ? 'fav.remove' : 'fav.add') : t('fav.signIn')} aria-pressed={fav}>{fav ? '★' : '☆'}</button>
          <button className={`chip ${inCompare ? 'on' : ''}`} onClick={onToggleCompare}>{inCompare ? t('compare.on') : t('compare.add')}</button>
          <button className="icon-btn" onClick={onClose} aria-label={t('p.close')}>✕</button>
        </div>
      </header>

      <nav className="tabs">
        {(['now', 'forecast', 'species', 'analytics', 'report'] as Tab[]).map((k) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(`tab.${k}`)}</button>
        ))}
      </nav>

      <div className="panel-body">
        {err && <div className="alert">{err}</div>}
        {!p && !err && <div className="loading">{t('p.loading')}</div>}
        {p && tab === 'now' && <NowTab p={p} spName={spName} meta={meta} onNeedLogin={onNeedLogin} />}
        {p && tab === 'forecast' && <ForecastTab p={p} spName={spName} />}
        {p && tab === 'species' && <SpeciesTab p={p} />}
        {p && tab === 'analytics' && <AnalyticsTab id={id} meta={meta} />}
        {p && tab === 'report' && <ReportTab p={p} />}
      </div>
    </aside>
  );
}

function ScoreRing({ score, label }: { score: number; label: string }) {
  const c = 2 * Math.PI * 42;
  return (
    <div className="ring">
      <svg viewBox="0 0 100 100" width="104" height="104" aria-hidden>
        <circle cx="50" cy="50" r="42" stroke="rgba(255,255,255,0.08)" strokeWidth="9" fill="none" />
        <circle cx="50" cy="50" r="42" stroke={scoreColor(score)} strokeWidth="9" fill="none" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <div className="ring-inner"><b>{score}</b><span>{label}</span></div>
    </div>
  );
}

function AlertForm({ p, meta, onNeedLogin }: { p: Profile; meta: Meta; onNeedLogin: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(70);
  const [sp, setSp] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!open) return <button className="btn ghost small-inline" onClick={() => (user ? setOpen(true) : onNeedLogin())}>🔔 {t('al.create')}</button>;
  return (
    <div className="card alert-form">
      <h3>{t('al.title')}</h3>
      <label className="f-row"><span>{t('al.when')}: <b>{min}</b></span>
        <input type="range" min={40} max={95} step={5} value={min} onChange={(e) => setMin(Number(e.target.value))} />
      </label>
      <select className="select" value={sp} onChange={(e) => setSp(e.target.value)}>
        <option value="">{t('ac.anySpecies')}</option>
        {p.species.map((s) => <option key={s.id} value={s.id}>{meta.species.find((x) => x.id === s.id)?.name ?? s.name}</option>)}
      </select>
      <div className="btn-row">
        <button className="btn" onClick={async () => {
          try { await api.createAlert({ locationId: p.location.id, speciesId: sp || undefined, minScore: min }); setMsg(t('al.saved')); }
          catch (e: any) { setMsg(e.message); }
        }}>{t('al.create')}</button>
      </div>
      {msg && <p className="fine">{msg}</p>}
    </div>
  );
}

function NowTab({ p, spName, meta, onNeedLogin }: { p: Profile; spName: (s: string | null) => string; meta: Meta; onNeedLogin: () => void }) {
  const { t, v, lang } = useI18n();
  const n = p.now, w = p.now.weather, wa = n.water, a = n.astronomy, L = p.location, ds = p.dataStatus;
  const rec = p.recommendation.today ?? p.recommendation.tomorrow;
  const trend = (x: number | null) => (x == null ? '' : `${x >= 0 ? '+' : ''}${num(x, 1, '', lang)}`);
  const wk = weatherKey(w.code);
  return (
    <>
      {n.safety.map((s) => <div key={s} className="alert danger">⚠ {s}</div>)}
      {L.safety && <div className="alert">ℹ {L.safety}</div>}

      <section className="score-hero">
        <ScoreRing score={n.score} label={n.label} />
        <div className="score-meta">
          <div className="kv"><span>{t('p.score')}</span><b>{n.score}/100</b></div>
          <div className="kv"><span>{t('p.confidence')}</span><b className={`conf ${n.confidenceLevel}`}>{n.confidenceLabel} ({Math.round(n.confidence * 100)}%)</b></div>
          <div className="kv"><span>{t('p.probability')}</span><b>{n.probability != null ? `${n.probability}%` : t('p.notCalibrated')}</b></div>
          <div className="kv"><span>{t('p.mostActive')}</span><b>{spName(n.topSpecies)}</b></div>
          <p className="fine">{n.probabilityNote}</p>
        </div>
      </section>

      {rec && (
        <section className="card rec">
          <h3>{t('p.recommendation')}</h3>
          <p className="rec-head">{rec.headline}</p>
          <div className="rec-grid">
            <div><span>{t('p.bait')}</span>{rec.bait.join(', ')}</div>
            <div><span>{t('p.technique')}</span>{rec.technique}</div>
            <div><span>{t('p.tackle')}</span>{rec.tackle}</div>
          </div>
          {p.recommendation.today && p.recommendation.tomorrow && <p className="fine">{t('p.tomorrow', { x: p.recommendation.tomorrow.headline })}</p>}
          <div className="btn-row"><AlertForm p={p} meta={meta} onNeedLogin={onNeedLogin} /></div>
        </section>
      )}

      <section className="two-col">
        <div className="card">
          <h3>{t('p.raising')}</h3>
          <ul className="factors pos">{n.explanation.positive.length ? n.explanation.positive.map((x) => <li key={x}>{x}</li>) : <li className="muted">{t('p.noPositive')}</li>}</ul>
        </div>
        <div className="card">
          <h3>{t('p.lowering')}</h3>
          <ul className="factors neg">{n.explanation.negative.length ? n.explanation.negative.map((x) => <li key={x}>{x}</li>) : <li className="muted">{t('p.noNegative')}</li>}</ul>
        </div>
      </section>

      <section className="card">
        <h3>{t('p.weather')} <Badge kind="obs" text={`${w.source} · ${fmtAgo(w.retrievedAt, t)}`} /></h3>
        <div className="stat-grid">
          <Stat k={t('p.conditions')} v={wk ? t(wk) : '—'} />
          <Stat k={t('p.air')} v={num(w.tempC, 1, '°C', lang)} />
          <Stat k={t('p.pressure')} v={`${num(w.pressureHpa, 0)} hPa`} s={`${trend(w.pressureTrend3h)} /3h · ${trend(w.pressureTrend24h)} /24h`} />
          <Stat k={t('p.wind')} v={`${num(w.windMs, 1, '', lang)} m/s ${windDir(w.windDir, t)}`} s={t('p.gusts', { g: num(w.gustMs, 0) })} />
          <Stat k={t('p.cloud')} v={num(w.cloudPct, 0, '%')} />
          <Stat k={t('p.humidity')} v={num(w.humidity, 0, '%')} />
          <Stat k={t('p.rainNow')} v={num(w.precipMm, 1, ' mm', lang)} />
          <Stat k={t('p.rain2472')} v={`${num(w.rain24h, 1, '', lang)} / ${num(w.rain72h, 1, '', lang)} mm`} />
        </div>
        {w.quality !== 'ok' && <p className="fine warn">{t('p.qualityFlag', { q: w.quality })}</p>}
      </section>

      <section className="card">
        <h3>{t('p.water')} <Badge kind="model" text={t('p.modeled')} /></h3>
        <div className="stat-grid">
          <Stat k={t('p.waterTemp')} v={num(wa.tempC, 1, '°C', lang)} s={t('p.estimated')} />
          <Stat k={t('p.ice')} v={wa.ice ? t('p.likely') : t('p.no')} />
          <Stat k={t('p.turbidity')} v={num(wa.turbidityIndex, 2, '', lang)} s={t('p.turbidityScale')} />
          {L.waterType === 'river' && <Stat k={t('p.discharge')} v={wa.dischargeM3s != null ? `${num(wa.dischargeM3s, 1, '', lang)} m³/s` : 'n/a'}
            s={wa.dischargeRatio != null ? t('p.vsMedian', { p: Math.round((wa.dischargeRatio - 1) * 100) }) : 'GloFAS'} />}
        </div>
        <p className="fine">{wa.tempMethod}. {wa.dischargeSource ? t('p.dischargeLine', { src: wa.dischargeSource, ago: fmtAgo(wa.dischargeRetrievedAt, t) }) : ''}</p>
      </section>

      <section className="card">
        <h3>{t('p.sunMoon')} <Badge kind="calc" text={t('p.computed')} /></h3>
        <div className="stat-grid">
          <Stat k={t('p.sunrise')} v={fmtTime(a.sunrise)} />
          <Stat k={t('p.sunset')} v={fmtTime(a.sunset)} />
          <Stat k={t('p.moon')} v={a.moonPhaseName} s={t('p.lit', { p: Math.round(a.moonIllumination * 100) })} />
          <Stat k={t('p.moonRiseSet')} v={`${fmtTime(a.moonrise)} / ${fmtTime(a.moonset)}`} />
        </div>
      </section>

      <section className="card">
        <h3>{t('p.location')}</h3>
        <div className="stat-grid">
          <Stat k={t('p.coordinates')} v={`${L.lat.toFixed(4)}, ${L.lon.toFixed(4)}`} s={L.coordVerified ? t('p.coordVerified') : t('p.coordApprox')} />
          <Stat k={t('p.elevation')} v={`${Math.round(L.elevation)} m`} />
          {L.access.road === 'unknown'
            ? <Stat k={t('p.access')} v={t('p.accessUnknown')} />
            : <Stat k={t('p.access')} v={v(L.access.difficulty)} s={t('p.roadWalk', { road: v(L.access.road), min: L.access.walkMin })} />}
          <Stat k={t('p.parking')} v={L.access.parking ? t('p.yes') : t('p.parkingNo')} />
          <Stat k={t('p.boatLaunch')} v={L.boatLaunch ? t('p.yes') : t('p.no')} />
          <Stat k={t('p.facilities')} v={L.facilities.length ? L.facilities.map(v).join(', ') : t('p.noneKnown')} />
        </div>
        {L.source.startsWith('OpenStreetMap') && <p className="fine">{t('p.osmGenerated')}</p>}
        <div className="btn-row">
          <a className="btn" href={`https://www.google.com/maps/dir/?api=1&destination=${L.lat},${L.lon}`} target="_blank" rel="noreferrer">{t('p.directions', { x: 'Google' })}</a>
          <a className="btn ghost" href={`https://www.openstreetmap.org/directions?to=${L.lat}%2C${L.lon}`} target="_blank" rel="noreferrer">{t('p.directions', { x: 'OSM' })}</a>
        </div>
      </section>

      <p className="fine">
        {t('p.footer', { v: ds.modelVersion, p: fmtAgo(ds.predictionTimestamp, t), s: ds.weatherSource, w: fmtAgo(ds.weatherRetrievedAt, t) })}
        {ds.stale && <b className="warn"> · {t('p.stale')}</b>}
      </p>
    </>
  );
}

export function Stat({ k, v, s }: { k: string; v: string; s?: string }) {
  return <div className="stat"><span>{k}</span><b>{v}</b>{s && <em>{s}</em>}</div>;
}

export function Badge({ kind, text }: { kind: 'obs' | 'model' | 'fc' | 'calc' | 'hist'; text: string }) {
  return <span className={`badge ${kind}`}>{text}</span>;
}
