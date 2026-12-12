import { db, nowIso, tx } from '../db/db.ts';
import { WEATHER_PROVIDERS, fetchArchive, type HourlyWeather, type Point } from '../providers/weather.ts';
import { fetchDischarge } from '../providers/hydro.ts';
import { markSourceError, markSourceOk } from '../providers/http.ts';
import { buildConditions, localParts } from '../engine/conditions.ts';
import { computeLocation, ctxOf, getLocations, getLocationSpecies, type LocationRow } from '../engine/run.ts';
import { MODEL_VERSION, scoreHour, type HourPrediction } from '../engine/score.ts';
import { refitCalibration } from '../engine/calibration.ts';
import { broadcast } from '../realtime/sse.ts';
import { evaluateAlerts } from './alerts.ts';
import { runOsmImport } from './osm.ts';
import { purgeExpiredSessions } from '../auth/auth.ts';

const points = (locs: LocationRow[]): Point[] => locs.map((l) => ({ id: l.id, lat: l.lat, lon: l.lon, elev: l.elevation_m ?? 0 }));

// ── Validation / QC ──────────────────────────────────────────────────────────

const RANGES: Record<string, [number, number]> = {
  tempC: [-45, 50], humidity: [0, 100], pressureHpa: [930, 1070], cloudPct: [0, 100],
  precipMm: [0, 150], windMs: [0, 60], windDir: [0, 360], gustMs: [0, 80],
};

export function validateHour(h: HourlyWeather, prev?: HourlyWeather): { row: HourlyWeather; quality: 'ok' | 'suspect' | 'missing' } {
  const row = { ...h };
  let suspect = false;
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = (row as any)[k];
    if (v != null && (v < lo || v > hi || !Number.isFinite(v))) { (row as any)[k] = null; suspect = true; }
  }
  // Spike detection: >8 °C or >6 hPa jump in one hour is physically implausible here.
  if (prev && row.tempC != null && prev.tempC != null && Math.abs(row.tempC - prev.tempC) > 8) suspect = true;
  if (prev && row.pressureHpa != null && prev.pressureHpa != null && Math.abs(row.pressureHpa - prev.pressureHpa) > 6) suspect = true;
  const missing = row.tempC == null && row.pressureHpa == null && row.windMs == null;
  return { row, quality: missing ? 'missing' : suspect ? 'suspect' : 'ok' };
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

export async function ingestWeather(locs: LocationRow[]) {
  const pts = points(locs);
  for (const provider of WEATHER_PROVIDERS) {
    try {
      const { series, fetchedAt, fromCache } = await provider.fetchHourly(pts);
      markSourceOk(provider.id);
      if (fromCache) return { provider: provider.id, fromCache: true, rows: 0, gaps: 0 };
      const now = Date.now();
      let rows = 0, gaps = 0;
      const up = db.prepare(`INSERT INTO weather_hourly(location_id, ts, kind, temp_c, humidity, pressure_hpa, cloud_pct, precip_mm,
          wind_ms, wind_dir, gust_ms, weather_code, source_id, retrieved_at, quality)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(location_id, ts) DO UPDATE SET kind=excluded.kind, temp_c=excluded.temp_c, humidity=excluded.humidity,
          pressure_hpa=excluded.pressure_hpa, cloud_pct=excluded.cloud_pct, precip_mm=excluded.precip_mm, wind_ms=excluded.wind_ms,
          wind_dir=excluded.wind_dir, gust_ms=excluded.gust_ms, weather_code=excluded.weather_code, source_id=excluded.source_id,
          retrieved_at=excluded.retrieved_at, quality=excluded.quality`);
      tx(() => {
        for (const [locId, hours] of series) {
          let prev: HourlyWeather | undefined;
          let prevMs = 0;
          for (const h of hours) {
            const ms = Date.parse(h.ts);
            if (prevMs && ms - prevMs > 3600_000) gaps++;
            const { row, quality } = validateHour(h, prev);
            up.run(locId, row.ts, ms <= now ? 'analysis' : 'forecast', row.tempC, row.humidity, row.pressureHpa, row.cloudPct,
              row.precipMm, row.windMs, row.windDir, row.gustMs, row.weatherCode, provider.id, fetchedAt, quality);
            prev = h; prevMs = ms; rows++;
          }
        }
      });
      return { provider: provider.id, fromCache: false, rows, gaps };
    } catch (e) {
      markSourceError(provider.id, e);
      console.error(`[weather] ${provider.id} failed:`, (e as Error).message);
    }
  }
  throw new Error('All weather providers failed');
}

export async function ingestHydro(locs: LocationRow[]) {
  const rivers = locs.filter((l) => l.water_type === 'river');
  if (!rivers.length) return { rows: 0 };
  try {
    const data = await fetchDischarge(points(rivers));
    markSourceOk('glofas');
    const t = nowIso();
    let rows = 0;
    const up = db.prepare(`INSERT INTO hydro_daily(location_id, date, discharge_m3s, kind, source_id, retrieved_at, quality)
      VALUES (?,?,?,?, 'glofas', ?, ?) ON CONFLICT(location_id, date) DO UPDATE SET discharge_m3s=excluded.discharge_m3s,
      kind=excluded.kind, retrieved_at=excluded.retrieved_at, quality=excluded.quality`);
    tx(() => {
      for (const [id, days] of data) for (const d of days) {
        const q = d.dischargeM3s == null ? 'missing' : d.dischargeM3s < 0 ? 'suspect' : 'ok';
        up.run(id, d.date, d.dischargeM3s, d.kind, t, q); rows++;
      }
    });
    return { rows };
  } catch (e) {
    markSourceError('glofas', e);
    console.error('[hydro] failed:', (e as Error).message);
    return { rows: 0, error: (e as Error).message };
  }
}

function dailyAggregate(preds: HourPrediction[], temps: (number | null)[], precips: (number | null)[]) {
  const byDate = new Map<string, { scores: number[]; hours: number[]; temps: number[]; precip: number; species: Record<string, number> }>();
  preds.forEach((p, i) => {
    const lp = localParts(p.ts);
    let d = byDate.get(lp.date);
    if (!d) { d = { scores: [], hours: [], temps: [], precip: 0, species: {} }; byDate.set(lp.date, d); }
    d.scores.push(p.score); d.hours.push(lp.hour);
    if (temps[i] != null) d.temps.push(temps[i]!);
    d.precip += precips[i] ?? 0;
    for (const s of p.species) d.species[s.id] = Math.max(d.species[s.id] ?? 0, s.score);
  });
  return [...byDate.entries()].filter(([, d]) => d.scores.length >= 20).map(([date, d]) => {
    let bi = 0;
    d.scores.forEach((s, i) => { if (s > d.scores[bi]) bi = i; });
    return {
      date,
      best: Math.max(...d.scores),
      mean: d.scores.reduce((a, b) => a + b, 0) / d.scores.length,
      bestHour: d.hours[bi],
      temp: d.temps.length ? d.temps.reduce((a, b) => a + b, 0) / d.temps.length : null,
      precip: d.precip,
      species: Object.fromEntries(Object.entries(d.species).map(([k, v]) => [k, Math.round(v)])),
    };
  });
}

const upDaily = () => db.prepare(`INSERT INTO daily_scores(location_id, date, kind, model_version, best_score, mean_score, best_hour, temp_mean_c, precip_mm, species)
  VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(location_id, date, kind) DO UPDATE SET model_version=excluded.model_version,
  best_score=excluded.best_score, mean_score=excluded.mean_score, best_hour=excluded.best_hour, temp_mean_c=excluded.temp_mean_c,
  precip_mm=excluded.precip_mm, species=excluded.species`);

export function recompute(locs: LocationRow[]) {
  const now = Date.now();
  const keepFrom = new Date(now - 24 * 3600_000).toISOString();
  const curHour = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString();
  const todayLocal = localParts(new Date(now).toISOString()).date;
  const t = nowIso();
  const changes: { id: string; from: number; to: number }[] = [];

  const upPred = db.prepare(`INSERT INTO predictions(location_id, ts, computed_at, model_version, score, confidence, water_temp_c, detail)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(location_id, ts) DO UPDATE SET computed_at=excluded.computed_at, model_version=excluded.model_version,
    score=excluded.score, confidence=excluded.confidence, water_temp_c=excluded.water_temp_c, detail=excluded.detail`);
  const snap = db.prepare(`INSERT OR IGNORE INTO prediction_snapshots(location_id, ts, model_version, score, confidence, top_species) VALUES (?,?,?,?,?,?)`);
  const ud = upDaily();
  const prevScore = db.prepare('SELECT score FROM predictions WHERE location_id = ? AND ts = ?');

  let n = 0;
  for (const loc of locs) {
    const r = computeLocation(loc, undefined, now);
    const old = prevScore.get(loc.id, curHour) as { score: number } | undefined;
    tx(() => {
      r.preds.forEach((p, i) => {
        if (p.ts < keepFrom) return;
        const detail = { s: Object.fromEntries(p.species.map((s) => [s.id, s.score])), safety: p.safety };
        upPred.run(loc.id, p.ts, t, MODEL_VERSION, p.score, p.confidence, r.conds[i].waterTempC, JSON.stringify(detail));
        n++;
        if (p.ts === curHour) {
          snap.run(loc.id, p.ts, MODEL_VERSION, p.score, p.confidence, p.species[0]?.id ?? null);
          if (old && Math.abs(old.score - p.score) >= 10) changes.push({ id: loc.id, from: old.score, to: p.score });
        }
      });
      // Past days come from Open-Meteo analysis data (skip 14 warm-up days for the water model).
      const warmupEnd = r.conds[0] ? localParts(new Date(Date.parse(r.conds[0].ts) + 14 * 86400_000).toISOString()).date : todayLocal;
      for (const d of dailyAggregate(r.preds, r.conds.map((c) => c.w.tempC), r.conds.map((c) => c.w.precipMm))) {
        if (d.date < warmupEnd) continue;
        ud.run(loc.id, d.date, d.date < todayLocal ? 'analysis' : 'forecast', MODEL_VERSION, d.best, d.mean, d.bestHour, d.temp, d.precip, JSON.stringify(d.species));
      }
    });
  }
  db.prepare('DELETE FROM predictions WHERE ts < ?').run(keepFrom);
  return { predictions: n, significantChanges: changes };
}

/**
 * Model hindcast over the past year using ERA5 reanalysis weather.
 * This is "what the model would have said", labelled as such — not observed catches.
 */
export async function hindcast(locs: LocationRow[]) {
  const end = new Date(Date.now() - 6 * 86400_000);
  const endDate = end.toISOString().slice(0, 10);
  const need = locs.filter((l) => {
    const r = db.prepare(`SELECT MAX(date) AS d, COUNT(*) AS n FROM daily_scores WHERE location_id = ? AND kind = 'hindcast'`).get(l.id) as { d: string | null; n: number };
    return !r.d || r.n < 300 || r.d < new Date(end.getTime() - 7 * 86400_000).toISOString().slice(0, 10);
  });
  // Open-Meteo fair use: a year of history counts ~27 calls per location, so backfill at most 40 per day.
  need.splice(40);
  if (!need.length) return { locations: 0 };
  const startDate = new Date(end.getTime() - 380 * 86400_000).toISOString().slice(0, 10);
  let series: Map<string, HourlyWeather[]>;
  try {
    series = await fetchArchive(points(need), startDate, endDate);
    markSourceOk('open-meteo-archive');
  } catch (e) {
    markSourceError('open-meteo-archive', e);
    throw e;
  }
  const ud = upDaily();
  let days = 0;
  for (const loc of need) {
    const hours = series.get(loc.id);
    if (!hours?.length) continue;
    const ctx = ctxOf(loc);
    const sp = getLocationSpecies(loc.id);
    const conds = buildConditions(ctx, hours.filter((h) => h.tempC != null), null, Date.now());
    const preds = conds.map((c) => scoreHour(ctx, sp, c, {}, { weatherSource: 'primary', weatherAgeMin: 0, hasDischarge: false, reportsCount: 0 }));
    const agg = dailyAggregate(preds, conds.map((c) => c.w.tempC), conds.map((c) => c.w.precipMm));
    tx(() => {
      // Skip the first 14 days: water-temperature model needs warm-up history.
      for (const d of agg.slice(14)) {
        ud.run(loc.id, d.date, 'hindcast', MODEL_VERSION, d.best, d.mean, d.bestHour, d.temp, d.precip, JSON.stringify(d.species));
        days++;
      }
    });
  }
  return { locations: need.length, days };
}

// ── Orchestration ────────────────────────────────────────────────────────────

async function runJob<T>(name: string, fn: () => Promise<T> | T): Promise<T | undefined> {
  const id = Number(db.prepare(`INSERT INTO job_runs(job, started_at, status) VALUES (?, ?, 'running')`).run(name, nowIso()).lastInsertRowid);
  try {
    const r = await fn();
    db.prepare(`UPDATE job_runs SET finished_at=?, status='ok', detail=? WHERE id=?`).run(nowIso(), JSON.stringify(r ?? null), id);
    return r;
  } catch (e) {
    db.prepare(`UPDATE job_runs SET finished_at=?, status='error', detail=? WHERE id=?`).run(nowIso(), (e as Error).message, id);
    console.error(`[job:${name}]`, (e as Error).message);
    return undefined;
  }
}

let running = false;
let lastHindcastDay = '';

export async function runPipeline() {
  if (running) return { skipped: true };
  running = true;
  try {
    const locs = getLocations();
    const weather = await runJob('ingest_weather', () => ingestWeather(locs));
    const hydro = await runJob('ingest_hydro', () => ingestHydro(locs));
    const scored = await runJob('recompute', () => recompute(locs));
    await runJob('alerts', () => evaluateAlerts());
    purgeExpiredSessions();
    db.prepare(`DELETE FROM job_runs WHERE started_at < datetime('now', '-14 days') AND job != 'osm_import'`).run();
    broadcast('scores-updated', { at: nowIso(), weather, hydro, changes: scored?.significantChanges ?? [] });

    const today = new Date().toISOString().slice(0, 10);
    if (lastHindcastDay !== today) {
      lastHindcastDay = today;
      // Hindcast and calibration are heavy and daily; don't block the realtime path.
      setTimeout(async () => {
        await runJob('hindcast', () => hindcast(getLocations()));
        await runJob('calibration', () => refitCalibration());
        // OSM changes slowly and Overpass is a shared service: refresh weekly.
        const lastOsm = db.prepare(`SELECT MAX(started_at) AS t FROM job_runs WHERE job = 'osm_import' AND status = 'ok'`).get() as { t: string | null };
        if (!lastOsm.t || Date.now() - Date.parse(lastOsm.t) > 7 * 86400_000) await runJob('osm_import', () => runOsmImport());
        broadcast('analytics-updated', { at: nowIso() });
      }, 1000);
    }
    return { weather, hydro, scored: scored ? { predictions: scored.predictions } : undefined };
  } finally {
    running = false;
  }
}
