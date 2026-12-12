import { db } from '../db/db.ts';
import type { HourlyWeather } from '../providers/weather.ts';
import type { WaterType } from '../domain/species.ts';
import { buildConditions, type HourConditions, type LocationCtx } from './conditions.ts';
import { scoreHour, type HourPrediction, type LocationSpecies, type ReportStats } from './score.ts';

export interface LocationRow {
  id: string; name: string; name_ka: string; water_type: WaterType; water_body: string; region: string;
  lat: number; lon: number; elevation_m: number; access: string; facilities: string; boat_launch: number;
  popularity: number; safety: string | null; coord_verified: number; source: string; updated_at: string;
  safety_ka: string | null; osm_id: string | null; coord_note: string | null;
}

export const ctxOf = (l: LocationRow): LocationCtx => ({
  id: l.id, type: l.water_type, elev: l.elevation_m ?? 0, lat: l.lat, lon: l.lon, popularity: l.popularity,
});

export function getLocations(): LocationRow[] {
  return db.prepare('SELECT * FROM locations ORDER BY name').all() as unknown as LocationRow[];
}

export function getLocation(id: string): LocationRow | undefined {
  return db.prepare('SELECT * FROM locations WHERE id = ?').get(id) as unknown as LocationRow | undefined;
}

export function getLocationSpecies(id: string): LocationSpecies[] {
  return (db.prepare('SELECT species_id, abundance, evidence FROM location_species WHERE location_id = ? ORDER BY abundance DESC').all(id) as any[])
    .map((r) => ({ speciesId: r.species_id, abundance: r.abundance, evidence: r.evidence }));
}

export function getReportStats(id: string): { stats: ReportStats; count: number } {
  const rows = db.prepare(`SELECT species_id, SUM(caught) AS s, SUM(1 - caught) AS f FROM catch_reports
    WHERE location_id = ? AND status = 'verified' AND fished_at >= datetime('now', '-365 days') GROUP BY species_id`).all(id) as any[];
  const stats: ReportStats = {};
  let count = 0;
  for (const r of rows) { if (r.species_id) stats[r.species_id] = { s: r.s, f: r.f }; count += r.s + r.f; }
  return { stats, count };
}

interface WeatherDbRow {
  ts: string; temp_c: number | null; humidity: number | null; pressure_hpa: number | null; cloud_pct: number | null;
  precip_mm: number | null; wind_ms: number | null; wind_dir: number | null; gust_ms: number | null; weather_code: number | null;
  source_id: string; retrieved_at: string; kind: string; quality: string;
}

export function getWeatherRows(id: string, fromIso: string): WeatherDbRow[] {
  return db.prepare('SELECT * FROM weather_hourly WHERE location_id = ? AND ts >= ? ORDER BY ts').all(id, fromIso) as unknown as WeatherDbRow[];
}

export const toHourly = (r: WeatherDbRow): HourlyWeather => ({
  ts: r.ts, tempC: r.temp_c, humidity: r.humidity, pressureHpa: r.pressure_hpa, cloudPct: r.cloud_pct,
  precipMm: r.precip_mm, windMs: r.wind_ms, windDir: r.wind_dir, gustMs: r.gust_ms, weatherCode: r.weather_code,
});

export function getDischarge(id: string): Map<string, number | null> | null {
  const rows = db.prepare('SELECT date, discharge_m3s FROM hydro_daily WHERE location_id = ? ORDER BY date').all(id) as any[];
  if (!rows.length) return null;
  return new Map(rows.map((r) => [r.date, r.discharge_m3s]));
}

export interface LocationComputation {
  loc: LocationRow;
  species: LocationSpecies[];
  conds: HourConditions[];
  preds: HourPrediction[];
  weatherRows: WeatherDbRow[];
  reportsCount: number;
  hasDischarge: boolean;
}

/** Full engine run for one location from stored data. */
export function computeLocation(loc: LocationRow, speciesFilter?: string, nowMs = Date.now()): LocationComputation {
  const from = new Date(nowMs - 31 * 86400_000).toISOString();
  const weatherRows = getWeatherRows(loc.id, from);
  const species = getLocationSpecies(loc.id);
  const discharge = loc.water_type === 'river' ? getDischarge(loc.id) : null;
  const { stats, count } = getReportStats(loc.id);
  const ctx = ctxOf(loc);
  const conds = buildConditions(ctx, weatherRows.map(toHourly), discharge, nowMs);
  const latestRetrieval = weatherRows.reduce((m, r) => (r.retrieved_at > m ? r.retrieved_at : m), '');
  const weatherAgeMin = latestRetrieval ? (nowMs - Date.parse(latestRetrieval)) / 60000 : 9999;
  const preds = conds.map((c, i) => scoreHour(ctx, species, c, stats, {
    weatherSource: weatherRows[i].source_id === 'open-meteo' ? 'primary' : 'fallback',
    weatherAgeMin,
    hasDischarge: c.dischargeRatio != null,
    reportsCount: count,
  }, speciesFilter));
  return { loc, species, conds, preds, weatherRows, reportsCount: count, hasDischarge: !!discharge };
}
