import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type Grid, type LocationSummary, type Meta, type OsmLayers } from './api';
import { MapView, type LayerVisibility, type MapPoint } from './components/MapView';
import { Timeline } from './components/Timeline';
import { AssistantPanel } from './components/AssistantPanel';
import { LocationPanel } from './components/LocationPanel';
import { AccountModal, AuthModal, CompareModal, ModerationModal, StatusModal } from './components/Modals';
import { BANDS, BAND_LABELS, fmtAgo, haversineKm, scoreColor } from './lib/format';
import { useI18n } from './i18n';
import { useAuth } from './auth';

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
  favOnly: boolean;
}

const DEFAULT_FILTERS: Filters = { q: '', species: '', waterTypes: [], minScore: 0, technique: '', access: '', boat: false, parking: false, noRain: false, calm: false, maxKm: 0, favOnly: false };

export function App() {
  const { t, v, lang, setLang } = useI18n();
  const { user, favorites, unread, isRole, refresh } = useAuth();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [locs, setLocs] = useState<LocationSummary[]>([]);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [osm, setOsm] = useState<OsmLayers | null>(null);
  const [idx, setIdx] = useState(6);
  const [playing, setPlaying] = useState(false);
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [layers, setLayers] = useState<LayerVisibility>({ slipway: true, fishing_spot: false, protected: true });
  const [heatmap, setHeatmap] = useState(false);
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [modal, setModal] = useState<null | 'compare' | 'status' | 'auth' | 'account' | 'notifications' | 'moderation'>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; zoom?: number; seq: number } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const [assistant, setAssistant] = useState<'closed' | 'open' | 'hidden'>('closed');
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, g] = await Promise.all([api.locations(), api.grid(f.species || undefined)]);
      setLocs(l); setGrid(g); setLoadErr(null);
    } catch (e: any) { setLoadErr(e.message); }
  }, [f.species, lang]);

  useEffect(() => { api.meta().then(setMeta).catch((e) => setLoadErr(e.message)); }, [lang]);
  useEffect(() => { api.osmLayers().then(setOsm).catch(() => setOsm(null)); }, [lang]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (grid) setIdx((i) => Math.min(i, grid.hours.length - 1)); }, [grid]);

  // Live updates from the pipeline (and new notifications for signed-in users).
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('scores-updated', () => { load(); setRefreshKey((k) => k + 1); if (user) refresh(); });
    es.addEventListener('analytics-updated', () => setRefreshKey((k) => k + 1));
    return () => es.close();
  }, [load, user?.id]);

  const scoreAt = useCallback((l: LocationSummary): number | null => {
    const g = grid?.scores[l.id]?.[idx];
    if (g != null) return g;
    if (!grid || idx === grid.nowIndex) return f.species ? l.now?.speciesScores[f.species] ?? null : l.now?.score ?? null;
    return null;
  }, [grid, idx, f.species]);

  const techSpecies = useMemo(() => new Set(meta?.species.filter((s) => s.techniques.includes(f.technique)).map((s) => s.id) ?? []), [meta, f.technique]);

  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return locs.map((l) => ({ l, score: scoreAt(l), km: me ? haversineKm(me, l) : null })).filter(({ l, score, km }) => {
      if (q && ![l.nameEn, l.nameKa, l.waterBody, l.region, v(l.region)].some((s) => s?.toLowerCase().includes(q))) return false;
      if (f.favOnly && !favorites.has(l.id)) return false;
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
  }, [locs, scoreAt, f, me, techSpecies, favorites, v]);

  const points: MapPoint[] = useMemo(() => rows.map(({ l, score }) => ({ id: l.id, name: l.name, lat: l.lat, lon: l.lon, score, waterType: l.waterType, fav: favorites.has(l.id) })), [rows, favorites]);

  const select = (id: string) => {
    setSelected(id);
    const l = locs.find((x) => x.id === id);
    if (l) setFlyTo({ lat: l.lat, lon: l.lon, zoom: 10, seq: Date.now() });
  };

  const locate = () => {
    setGeoErr(null);
    if (!navigator.geolocation) return setGeoErr(t('err.geo'));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setMe(p); setF((x) => ({ ...x, maxKm: x.maxKm || 100 })); setFlyTo({ ...p, zoom: 8, seq: Date.now() });
      },
      (e) => setGeoErr(e.message),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  const activeFilterCount = [f.species, f.waterTypes.length, f.minScore, f.technique, f.access, f.boat, f.parking, f.noRain, f.calm, f.maxKm, f.favOnly].filter(Boolean).length;
  const lastUpdate = locs.map((l) => l.now?.computedAt).filter(Boolean).sort().at(-1);
  const spName = (id: string) => meta?.species.find((s) => s.id === id)?.name ?? id;
  const selLoc = locs.find((l) => l.id === selected);

  return (
    <div className="app">
      <MapView points={points} selectedId={selected} heatmap={heatmap} me={me} osm={osm} layers={layers} onSelect={select} flyTo={flyTo} />

      <div className="sidebar">
        <div className="brand">
          <div className="logo" aria-hidden>◉</div>
          <div><b>Fishing Intelligence</b><span>{t('brand.sub')}</span></div>
          <button className="status-pill" onClick={() => setModal('status')} title={t('status.title')}>
            <i className={lastUpdate && Date.now() - Date.parse(lastUpdate) < 45 * 60000 ? 'ok' : 'warn'} />{lastUpdate ? fmtAgo(lastUpdate, t) : t('status.noData')}
          </button>
        </div>

        <div className="toolbar">
          <button className="chip sm lang" onClick={() => setLang(lang === 'ka' ? 'en' : 'ka')} title={t('lang.switch')}>{lang === 'ka' ? 'EN' : 'ქარ'}</button>
          {user ? (
            <>
              <button className="chip sm user-chip" onClick={() => setModal('account')} title={user.email}>👤 {user.displayName}</button>
              <button className="chip sm bell" onClick={() => setModal('notifications')} aria-label={t('ac.notifications')}>🔔{unread > 0 && <i className="badge-dot">{unread}</i>}</button>
              {isRole('moderator') && <button className="chip sm" onClick={() => setModal('moderation')}>🛡 {t('mod.title')}</button>}
            </>
          ) : (
            <button className="chip sm on" onClick={() => setModal('auth')}>{t('au.signIn')}</button>
          )}
        </div>

        <input className="search" placeholder={t('search.ph')} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />

        <div className="quick">
          <select value={f.species} onChange={(e) => setF({ ...f, species: e.target.value })} aria-label={t('species.all')}>
            <option value="">{t('species.all')}</option>
            {meta?.species.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className={`chip ${showFilters || activeFilterCount ? 'on' : ''}`} onClick={() => setShowFilters(!showFilters)}>{t('btn.filters')}{activeFilterCount ? ` · ${activeFilterCount}` : ''}</button>
          <button className={`chip ${showLayers ? 'on' : ''}`} onClick={() => setShowLayers(!showLayers)}>{t('btn.layers')}</button>
          <button className={`chip ${heatmap ? 'on' : ''}`} onClick={() => setHeatmap(!heatmap)}>{t('btn.heatmap')}</button>
          <button className={`chip ${me ? 'on' : ''}`} onClick={locate}>◎ {t('btn.nearMe')}</button>
        </div>
        {geoErr && <div className="alert small">{geoErr}</div>}

        {showLayers && (
          <div className="filters">
            {(['protected', 'slipway', 'fishing_spot'] as const).map((k) => (
              <label key={k} className="check">
                <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />
                <i className={`swatch sw-${k}`} />{t(`layer.${k}`)}
              </label>
            ))}
            <p className="fine">© OpenStreetMap contributors (ODbL){osm?.importedAt ? ` · ${fmtAgo(osm.importedAt, t)}` : ''}</p>
          </div>
        )}

        {showFilters && meta && (
          <div className="filters">
            {user && (
              <label className="check"><input type="checkbox" checked={f.favOnly} onChange={(e) => setF({ ...f, favOnly: e.target.checked })} />★ {t('list.favorites')}</label>
            )}
            <div className="f-row">
              <span>{t('f.water')}</span>
              <div className="chips">
                {meta.waterTypes.map((w) => (
                  <button key={w} className={`chip sm ${f.waterTypes.includes(w) ? 'on' : ''}`}
                    onClick={() => setF({ ...f, waterTypes: f.waterTypes.includes(w) ? f.waterTypes.filter((x) => x !== w) : [...f.waterTypes, w] })}>
                    {t(`wt.${w}`)}
                  </button>
                ))}
              </div>
            </div>
            <label className="f-row"><span>{t('f.minScore', { n: f.minScore })}</span><input type="range" min={0} max={90} step={5} value={f.minScore} onChange={(e) => setF({ ...f, minScore: Number(e.target.value) })} /></label>
            <label className="f-row"><span>{t('f.technique')}</span>
              <select value={f.technique} onChange={(e) => setF({ ...f, technique: e.target.value })}>
                <option value="">{t('f.any')}</option>
                {meta.techniques.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label className="f-row"><span>{t('f.access')}</span>
              <select value={f.access} onChange={(e) => setF({ ...f, access: e.target.value as Filters['access'] })}>
                <option value="">{t('f.any')}</option><option value="easy">{t('f.easyOnly')}</option><option value="moderate">{t('f.easyModerate')}</option>
              </select>
            </label>
            <div className="f-row">
              <span>{t('f.facilities')}</span>
              <div className="chips">
                <button className={`chip sm ${f.boat ? 'on' : ''}`} onClick={() => setF({ ...f, boat: !f.boat })}>{t('f.boat')}</button>
                <button className={`chip sm ${f.parking ? 'on' : ''}`} onClick={() => setF({ ...f, parking: !f.parking })}>{t('f.parking')}</button>
                <button className={`chip sm ${f.noRain ? 'on' : ''}`} onClick={() => setF({ ...f, noRain: !f.noRain })}>{t('f.noRain')}</button>
                <button className={`chip sm ${f.calm ? 'on' : ''}`} onClick={() => setF({ ...f, calm: !f.calm })}>{t('f.calm')}</button>
              </div>
            </div>
            {me && (
              <label className="f-row"><span>{t('f.within', { km: f.maxKm || '∞' })}</span><input type="range" min={0} max={300} step={10} value={f.maxKm} onChange={(e) => setF({ ...f, maxKm: Number(e.target.value) })} /></label>
            )}
            <button className="link-btn" onClick={() => setF({ ...DEFAULT_FILTERS, q: f.q })}>{t('f.reset')}</button>
          </div>
        )}

        <button className="list-toggle" onClick={() => setListOpen(!listOpen)}>
          {t('list.count', { n: rows.length })}{f.species ? ` · ${spName(f.species)}` : ''} {listOpen ? '▾' : '▸'}
        </button>
        {loadErr && <div className="alert">{t('err.backend', { e: loadErr })}</div>}
        {listOpen && (
          <ul className="results">
            {rows.map(({ l, score, km }) => (
              <li key={l.id} className={l.id === selected ? 'sel' : ''} onClick={() => select(l.id)}>
                <span className="pill" style={{ background: scoreColor(score) }}>{score ?? '–'}</span>
                <div><b>{favorites.has(l.id) && <span className="fav-mark">★ </span>}{l.name}</b><span>{t(`wt.${l.waterType}`)} · {v(l.region)}{km != null ? ` · ${km.toFixed(0)} km` : ''}</span></div>
              </li>
            ))}
            {!rows.length && locs.length > 0 && <li className="muted">{t('list.none')}</li>}
          </ul>
        )}
      </div>

      <div className="legend">
        {BANDS.slice().reverse().map((b) => <span key={b.key}><i style={{ background: b.color }} />{BAND_LABELS[lang][b.key]}</span>)}
        <span className="legend-note">{t('legend.note')}</span>
      </div>

      {assistant !== 'open' && (
        <button className="assistant-fab" onClick={() => { setSelected(null); setAssistant('open'); }}>🎣 {t('as.open')}</button>
      )}
      {assistant !== 'closed' && (
        <div style={{ display: assistant === 'open' && !selected ? 'contents' : 'none' }}>
          <AssistantPanel locs={locs} me={me} onClose={() => setAssistant('closed')}
            onShowLocation={(id) => { setAssistant('hidden'); select(id); }} />
        </div>
      )}

      {compare.length > 0 && <button className="compare-tray" onClick={() => setModal('compare')}>{t('compare.n', { n: compare.length })}</button>}

      {grid && <Timeline hours={grid.hours} nowIndex={grid.nowIndex} index={idx} onChange={setIdx} playing={playing} onPlay={setPlaying} />}

      {selected && meta && (
        <LocationPanel
          id={selected} meta={meta} species={f.species || undefined} refreshKey={refreshKey}
          distanceKm={me && selLoc ? haversineKm(me, selLoc) : null}
          inCompare={compare.includes(selected)}
          onToggleCompare={() => setCompare((c) => (c.includes(selected) ? c.filter((x) => x !== selected) : [...c, selected].slice(-4)))}
          onClose={() => { setSelected(null); if (assistant === 'hidden') setAssistant('open'); }}
          onNeedLogin={() => setModal('auth')}
        />
      )}
      {modal === 'compare' && <CompareModal ids={compare} species={f.species || undefined} speciesName={f.species ? spName(f.species) : undefined}
        onClose={() => setModal(null)} onRemove={(id) => setCompare((c) => c.filter((x) => x !== id))} />}
      {modal === 'status' && <StatusModal onClose={() => setModal(null)} />}
      {modal === 'auth' && <AuthModal onClose={() => setModal(null)} />}
      {(modal === 'account' || modal === 'notifications') && meta && (
        <AccountModal locs={locs} meta={meta} initialTab={modal === 'notifications' ? 'notifications' : 'favorites'} onClose={() => setModal(null)} onOpen={select} />
      )}
      {modal === 'moderation' && meta && <ModerationModal locs={locs} meta={meta} onClose={() => setModal(null)} />}
    </div>
  );
}
