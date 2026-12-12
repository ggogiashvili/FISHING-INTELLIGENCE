import { useEffect, useState } from 'react';
import { api, type Meta, type Profile } from '../api';
import { WATER_TYPE_LABEL, fmtAgo, fmtTime, num, scoreColor, weatherText, windDirText } from '../lib/format';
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
}

export function LocationPanel({ id, meta, species, refreshKey, distanceKm, inCompare, onToggleCompare, onClose }: Props) {
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('now');

  useEffect(() => {
    let alive = true;
    setErr(null);
    api.profile(id, species).then((d) => alive && setP(d)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [id, species, refreshKey]);

  useEffect(() => { setTab('now'); setP(null); }, [id]);

  const spName = (sid: string | null) => meta.species.find((s) => s.id === sid)?.nameEn ?? sid ?? '—';

  return (
    <aside className="panel" aria-label="Location details">
      <header className="panel-head">
        <div>
          <h2>{p?.location.name ?? '…'}</h2>
          {p && <div className="sub">{p.location.nameKa} · {WATER_TYPE_LABEL[p.location.waterType]} · {p.location.region}{distanceKm != null ? ` · ${distanceKm.toFixed(0)} km away` : ''}</div>}
        </div>
        <div className="head-actions">
          <button className={`chip ${inCompare ? 'on' : ''}`} onClick={onToggleCompare}>{inCompare ? '✓ Comparing' : '+ Compare'}</button>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
      </header>

      <nav className="tabs">
        {(['now', 'forecast', 'species', 'analytics', 'report'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {{ now: 'Now', forecast: 'Forecast', species: 'Species', analytics: 'Analytics', report: 'Report catch' }[t]}
          </button>
        ))}
      </nav>

      <div className="panel-body">
        {err && <div className="alert">{err}</div>}
        {!p && !err && <div className="loading">Calculating conditions…</div>}
        {p && tab === 'now' && <NowTab p={p} spName={spName} />}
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
      <svg viewBox="0 0 100 100" width="104" height="104">
        <circle cx="50" cy="50" r="42" stroke="rgba(255,255,255,0.08)" strokeWidth="9" fill="none" />
        <circle cx="50" cy="50" r="42" stroke={scoreColor(score)} strokeWidth="9" fill="none" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <div className="ring-inner"><b>{score}</b><span>{label}</span></div>
    </div>
  );
}

function NowTab({ p, spName }: { p: Profile; spName: (s: string | null) => string }) {
  const n = p.now, w = n.weather, wa = n.water, a = n.astronomy, L = p.location, ds = p.dataStatus;
  const rec = p.recommendation.today ?? p.recommendation.tomorrow;
  const trend = (v: number | null) => (v == null ? '' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`);
  return (
    <>
      {n.safety.map((s) => <div key={s} className="alert danger">⚠ {s}</div>)}
      {L.safety && <div className="alert">ℹ {L.safety}</div>}

      <section className="score-hero">
        <ScoreRing score={n.score} label={n.label} />
        <div className="score-meta">
          <div className="kv"><span>Fishing Score</span><b>{n.score}/100</b></div>
          <div className="kv"><span>Confidence</span><b className={`conf ${n.confidenceLabel.toLowerCase()}`}>{n.confidenceLabel} ({Math.round(n.confidence * 100)}%)</b></div>
          <div className="kv"><span>Catch probability</span><b>{n.probability != null ? `${n.probability}%` : 'Not calibrated'}</b></div>
          <div className="kv"><span>Most active</span><b>{spName(n.topSpecies)}</b></div>
          <p className="fine">{n.probabilityNote}</p>
        </div>
      </section>

      {rec && (
        <section className="card rec">
          <h3>Recommendation</h3>
          <p className="rec-head">{rec.headline}</p>
          <div className="rec-grid">
            <div><span>Bait</span>{rec.bait.join(', ')}</div>
            <div><span>Technique</span>{rec.technique}</div>
            <div><span>Tackle</span>{rec.tackle}</div>
          </div>
          {p.recommendation.today && p.recommendation.tomorrow && <p className="fine">Tomorrow: {p.recommendation.tomorrow.headline}</p>}
        </section>
      )}

      <section className="two-col">
        <div className="card">
          <h3>Raising the score</h3>
          <ul className="factors pos">{n.explanation.positive.length ? n.explanation.positive.map((x) => <li key={x}>{x}</li>) : <li className="muted">No strong positive factors right now</li>}</ul>
        </div>
        <div className="card">
          <h3>Lowering the score</h3>
          <ul className="factors neg">{n.explanation.negative.length ? n.explanation.negative.map((x) => <li key={x}>{x}</li>) : <li className="muted">No significant negatives</li>}</ul>
        </div>
      </section>

      <section className="card">
        <h3>Weather <Badge kind="obs" text={`${w.source} · ${fmtAgo(w.retrievedAt)}`} /></h3>
        <div className="stat-grid">
          <Stat k="Conditions" v={weatherText(w.code)} />
          <Stat k="Air" v={num(w.tempC, 1, '°C')} />
          <Stat k="Pressure" v={`${num(w.pressureHpa, 0)} hPa`} s={`${trend(w.pressureTrend3h)} /3h · ${trend(w.pressureTrend24h)} /24h`} />
          <Stat k="Wind" v={`${num(w.windMs, 1)} m/s ${windDirText(w.windDir)}`} s={`gusts ${num(w.gustMs, 0)} m/s`} />
          <Stat k="Cloud" v={num(w.cloudPct, 0, '%')} />
          <Stat k="Humidity" v={num(w.humidity, 0, '%')} />
          <Stat k="Rain now" v={num(w.precipMm, 1, ' mm')} />
          <Stat k="Rain 24h / 72h" v={`${w.rain24h.toFixed(1)} / ${w.rain72h.toFixed(1)} mm`} />
        </div>
        {w.quality !== 'ok' && <p className="fine warn">Data quality flag: {w.quality}</p>}
      </section>

      <section className="card">
        <h3>Water <Badge kind="model" text="modeled" /></h3>
        <div className="stat-grid">
          <Stat k="Water temp" v={num(wa.tempC, 1, '°C')} s="estimated, not measured" />
          <Stat k="Ice" v={wa.ice ? 'Likely' : 'No'} />
          <Stat k="Turbidity index" v={wa.turbidityIndex.toFixed(2)} s="0 clear · 1 very turbid" />
          {L.waterType === 'river' && <Stat k="Discharge" v={wa.dischargeM3s != null ? `${wa.dischargeM3s.toFixed(1)} m³/s` : 'n/a'}
            s={wa.dischargeRatio != null ? `${Math.round((wa.dischargeRatio - 1) * 100)}% vs 60-day median` : 'GloFAS'} />}
        </div>
        <p className="fine">{wa.tempMethod}. {wa.dischargeSource ? `Discharge: ${wa.dischargeSource}, retrieved ${fmtAgo(wa.dischargeRetrievedAt)}.` : ''}</p>
      </section>

      <section className="card">
        <h3>Sun & moon <Badge kind="calc" text="computed" /></h3>
        <div className="stat-grid">
          <Stat k="Sunrise" v={fmtTime(a.sunrise)} />
          <Stat k="Sunset" v={fmtTime(a.sunset)} />
          <Stat k="Moon" v={a.moonPhaseName} s={`${Math.round(a.moonIllumination * 100)}% lit`} />
          <Stat k="Moonrise / set" v={`${fmtTime(a.moonrise)} / ${fmtTime(a.moonset)}`} />
        </div>
      </section>

      <section className="card">
        <h3>Location</h3>
        <div className="stat-grid">
          <Stat k="Coordinates" v={`${L.lat.toFixed(4)}, ${L.lon.toFixed(4)}`} s={L.coordVerified ? 'verified' : 'approximate — pending verification'} />
          <Stat k="Elevation" v={`${Math.round(L.elevation)} m`} />
          <Stat k="Access" v={L.access.difficulty} s={`${L.access.road} road · ~${L.access.walkMin} min walk`} />
          <Stat k="Parking" v={L.access.parking ? 'Yes' : 'No / roadside'} />
          <Stat k="Boat launch" v={L.boatLaunch ? 'Yes' : 'No'} />
          <Stat k="Facilities" v={L.facilities.length ? L.facilities.join(', ') : 'None known'} />
        </div>
        <div className="btn-row">
          <a className="btn" href={`https://www.google.com/maps/dir/?api=1&destination=${L.lat},${L.lon}`} target="_blank" rel="noreferrer">Directions (Google)</a>
          <a className="btn ghost" href={`https://www.openstreetmap.org/directions?to=${L.lat}%2C${L.lon}`} target="_blank" rel="noreferrer">Directions (OSM)</a>
        </div>
      </section>

      <p className="fine">
        Model {ds.modelVersion} · prediction {fmtAgo(ds.predictionTimestamp)} · weather {ds.weatherSource} {fmtAgo(ds.weatherRetrievedAt)}
        {ds.stale && <b className="warn"> · data stale</b>}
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
