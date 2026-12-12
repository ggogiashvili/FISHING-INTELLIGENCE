import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type Grid, type LocationSummary, type Meta } from './api';
import { MapView, type MapPoint } from './components/MapView';
import { Timeline } from './components/Timeline';
import { LocationPanel } from './components/LocationPanel';
import { CompareModal, StatusModal } from './components/Modals';
import { BANDS, WATER_TYPE_LABEL, fmtAgo, haversineKm, scoreColor } from './lib/format';

interface Filters {
  q: string;
  species: string;
  waterTypes: string[];
  minScore: number;
  technique: string;
  access: '' | 'easy' | 'moderate';
  boat: boolean;
  parking: boolean;
  noRain: boolean;
  calm: boolean;
  maxKm: number;
}

const DEFAULT_FILTERS: Filters = { q: '', species: '', waterTypes: [], minScore: 0, technique: '', access: '', boat: false, parking: false, noRain: false, calm: false, maxKm: 0 };

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [locs, setLocs] = useState<LocationSummary[]>([]);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [idx, setIdx] = useState(6);
  const [playing, setPlaying] = useState(false);
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [heatmap, setHeatmap] = useState(false);
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [showStatus, setShowStatus] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; zoom?: number; seq: number } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, g] = await Promise.all([api.locations(), api.grid(f.species || undefined)]);
      setLocs(l); setGrid(g); setLoadErr(null);
    } catch (e: any) { setLoadErr(e.message); }
  }, [f.species]);

  useEffect(() => { api.meta().then(setMeta).catch((e) => setLoadErr(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (grid) setIdx((i) => Math.min(i, grid.hours.length - 1)); }, [grid]);

  // Live updates from the pipeline.
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('scores-updated', () => { load(); setRefreshKey((k) => k + 1); });
    es.addEventListener('analytics-updated', () => setRefreshKey((k) => k + 1));
    return () => es.close();
  }, [load]);

  const scoreAt = useCallback((l: LocationSummary): number | null => {
    const g = grid?.scores[l.id]?.[idx];
    if (g != null) return g;
    if (idx === grid?.nowIndex || !grid) return f.species ? l.now?.speciesScores[f.species] ?? null : l.now?.score ?? null;
    return null;
  }, [grid, idx, f.species]);

  const techSpecies = useMemo(() => new Set(meta?.species.filter((s) => s.techniques.includes(f.technique)).map((s) => s.id) ?? []), [meta, f.technique]);

  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return locs.map((l) => ({ l, score: scoreAt(l), km: me ? haversineKm(me, l) : null })).filter(({ l, score, km }) => {
      if (q && ![l.name, l.nameKa, l.waterBody, l.region].some((s) => s?.toLowerCase().includes(q))) return false;
      if (f.species && !l.species.includes(f.species)) return false;
      if (f.waterTypes.length && !f.waterTypes.includes(l.waterType)) return false;
      if (f.minScore && (score ?? -1) < f.minScore) return false;
      if (f.technique && !l.species.some((s) => techSpecies.has(s))) return false;
      if (f.access === 'easy' && l.access.difficulty !== 'easy') return false;
      if (f.access === 'moderate' && l.access.difficulty === 'hard') return false;
      if (f.boat && !l.boatLaunch) return false;
      if (f.parking && !l.access.parking) return false;
      if (f.noRain && (l.weather?.precipMm ?? 0) > 0.1) return false;
      if (f.calm && (l.weather?.windMs ?? 0) > 6) return false;
      if (f.maxKm && km != null && km > f.maxKm) return false;
      return true;
    }).sort((a, b) => (f.maxKm && a.km != null && b.km != null ? a.km - b.km : (b.score ?? -1) - (a.score ?? -1)));
  }, [locs, scoreAt, f, me, techSpecies]);

  const points: MapPoint[] = useMemo(() => rows.map(({ l, score }) => ({ id: l.id, name: l.name, lat: l.lat, lon: l.lon, score, waterType: l.waterType })), [rows]);

  const select = (id: string) => {
    setSelected(id);
    const l = locs.find((x) => x.id === id);
    if (l) setFlyTo({ lat: l.lat, lon: l.lon, zoom: 10, seq: Date.now() });
  };

  const locate = () => {
    setGeoErr(null);
    if (!navigator.geolocation) return setGeoErr('Geolocation not supported');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setMe(p); setF((x) => ({ ...x, maxKm: x.maxKm || 100 })); setFlyTo({ ...p, zoom: 8, seq: Date.now() });
      },
      (e) => setGeoErr(e.message),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  const activeFilterCount = [f.species, f.waterTypes.length, f.minScore, f.technique, f.access, f.boat, f.parking, f.noRain, f.calm, f.maxKm].filter(Boolean).length;
  const lastUpdate = locs.map((l) => l.now?.computedAt).filter(Boolean).sort().at(-1);
  const spName = (id: string) => meta?.species.find((s) => s.id === id)?.nameEn ?? id;
  const selLoc = locs.find((l) => l.id === selected);

  return (
    <div className="app">
      <MapView points={points} selectedId={selected} heatmap={heatmap} me={me} onSelect={select} flyTo={flyTo} />

      <div className="sidebar">
        <div className="brand">
          <div className="logo" aria-hidden>◉</div>
          <div><b>Fishing Intelligence</b><span>Georgia · საქართველო</span></div>
          <button className="status-pill" onClick={() => setShowStatus(true)} title="Data sources & pipeline">
            <i className={lastUpdate && Date.now() - Date.parse(lastUpdate) < 45 * 60000 ? 'ok' : 'warn'} />{lastUpdate ? fmtAgo(lastUpdate) : 'no data'}
          </button>
        </div>

        <input className="search" placeholder="Search lake, river, region, village…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />

        <div className="quick">
          <select value={f.species} onChange={(e) => setF({ ...f, species: e.target.value })} aria-label="Species">
            <option value="">All species</option>
            {meta?.species.map((s) => <option key={s.id} value={s.id}>{s.nameEn} · {s.nameKa}</option>)}
          </select>
          <button className={`chip ${showFilters || activeFilterCount ? 'on' : ''}`} onClick={() => setShowFilters(!showFilters)}>Filters{activeFilterCount ? ` · ${activeFilterCount}` : ''}</button>
          <button className={`chip ${heatmap ? 'on' : ''}`} onClick={() => setHeatmap(!heatmap)}>Heatmap</button>
          <button className={`chip ${me ? 'on' : ''}`} onClick={locate} title="Use my location">◎ Near me</button>
        </div>
        {geoErr && <div className="alert small">{geoErr}</div>}

        {showFilters && meta && (
          <div className="filters">
            <div className="f-row">
              <span>Water</span>
              <div className="chips">
                {meta.waterTypes.map((w) => (
                  <button key={w} className={`chip sm ${f.waterTypes.includes(w) ? 'on' : ''}`}
                    onClick={() => setF({ ...f, waterTypes: f.waterTypes.includes(w) ? f.waterTypes.filter((x) => x !== w) : [...f.waterTypes, w] })}>
                    {WATER_TYPE_LABEL[w]}
                  </button>
                ))}
              </div>
            </div>
            <label className="f-row"><span>Min score {f.minScore}</span><input type="range" min={0} max={90} step={5} value={f.minScore} onChange={(e) => setF({ ...f, minScore: Number(e.target.value) })} /></label>
            <label className="f-row"><span>Technique</span>
              <select value={f.technique} onChange={(e) => setF({ ...f, technique: e.target.value })}>
                <option value="">Any</option>
                {meta.techniques.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="f-row"><span>Access</span>
              <select value={f.access} onChange={(e) => setF({ ...f, access: e.target.value as Filters['access'] })}>
                <option value="">Any</option><option value="easy">Easy only</option><option value="moderate">Easy or moderate</option>
              </select>
            </label>
            <div className="f-row">
              <span>Facilities & weather</span>
              <div className="chips">
                <button className={`chip sm ${f.boat ? 'on' : ''}`} onClick={() => setF({ ...f, boat: !f.boat })}>Boat launch</button>
                <button className={`chip sm ${f.parking ? 'on' : ''}`} onClick={() => setF({ ...f, parking: !f.parking })}>Parking</button>
                <button className={`chip sm ${f.noRain ? 'on' : ''}`} onClick={() => setF({ ...f, noRain: !f.noRain })}>No rain now</button>
                <button className={`chip sm ${f.calm ? 'on' : ''}`} onClick={() => setF({ ...f, calm: !f.calm })}>Wind ≤ 6 m/s</button>
              </div>
            </div>
            {me && (
              <label className="f-row"><span>Within {f.maxKm || '∞'} km</span><input type="range" min={0} max={300} step={10} value={f.maxKm} onChange={(e) => setF({ ...f, maxKm: Number(e.target.value) })} /></label>
            )}
            <button className="link-btn" onClick={() => setF({ ...DEFAULT_FILTERS, q: f.q })}>Reset filters</button>
          </div>
        )}

        <button className="list-toggle" onClick={() => setListOpen(!listOpen)}>
          {rows.length} locations{f.species ? ` · ${spName(f.species)}` : ''} {listOpen ? '▾' : '▸'}
        </button>
        {loadErr && <div className="alert">Backend unavailable: {loadErr}</div>}
        {listOpen && (
          <ul className="results">
            {rows.map(({ l, score, km }) => (
              <li key={l.id} className={l.id === selected ? 'sel' : ''} onClick={() => select(l.id)}>
                <span className="pill" style={{ background: scoreColor(score) }}>{score ?? '–'}</span>
                <div><b>{l.name}</b><span>{WATER_TYPE_LABEL[l.waterType]} · {l.region}{km != null ? ` · ${km.toFixed(0)} km` : ''}</span></div>
              </li>
            ))}
            {!rows.length && locs.length > 0 && <li className="muted">No locations match these filters.</li>}
          </ul>
        )}
      </div>

      <div className="legend">
        {BANDS.slice().reverse().map((b) => <span key={b.label}><i style={{ background: b.color }} />{b.label}</span>)}
        <span className="legend-note">Fishing Score — relative suitability, not a probability</span>
      </div>

      {compare.length > 0 && (
        <button className="compare-tray" onClick={() => setShowCompare(true)}>Compare ({compare.length})</button>
      )}

      {grid && <Timeline hours={grid.hours} nowIndex={grid.nowIndex} index={idx} onChange={setIdx} playing={playing} onPlay={setPlaying} />}

      {selected && meta && (
        <LocationPanel
          id={selected} meta={meta} species={f.species || undefined} refreshKey={refreshKey}
          distanceKm={me && selLoc ? haversineKm(me, selLoc) : null}
          inCompare={compare.includes(selected)}
          onToggleCompare={() => setCompare((c) => (c.includes(selected) ? c.filter((x) => x !== selected) : [...c, selected].slice(-4)))}
          onClose={() => setSelected(null)}
        />
      )}
      {showCompare && <CompareModal ids={compare} species={f.species || undefined} speciesName={f.species ? spName(f.species) : undefined}
        onClose={() => setShowCompare(false)} onRemove={(id) => setCompare((c) => c.filter((x) => x !== id))} />}
      {showStatus && <StatusModal onClose={() => setShowStatus(false)} />}
    </div>
  );
}
