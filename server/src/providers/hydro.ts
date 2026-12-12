import { getJson, registerSource } from './http.ts';
import { config } from '../config.ts';
import type { Point } from './weather.ts';

registerSource({ id: 'glofas', name: 'Copernicus GloFAS v4 river discharge (via Open-Meteo Flood API)', domain: 'hydrology', url: 'https://open-meteo.com/en/docs/flood-api', license: 'CC BY 4.0' });

export interface DailyDischarge { date: string; dischargeM3s: number | null; kind: 'reanalysis' | 'forecast' }

interface FloodResponse { daily: { time: string[]; river_discharge: (number | null)[] } }

/**
 * Daily modelled river discharge on a ~5 km grid. Good for large rivers (Mtkvari, Rioni,
 * Alazani); small mountain streams are poorly resolved, which the engine reflects in confidence.
 */
export async function fetchDischarge(points: Point[]) {
  const out = new Map<string, DailyDischarge[]>();
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < points.length; i += 25) {
    const group = points.slice(i, i + 25);
    const url = `https://flood-api.open-meteo.com/v1/flood?latitude=${group.map((p) => p.lat.toFixed(4)).join(',')}` +
      `&longitude=${group.map((p) => p.lon.toFixed(4)).join(',')}&daily=river_discharge&past_days=60&forecast_days=16`;
    const res = await getJson<FloodResponse | FloodResponse[]>(url, { maxAgeMin: config.hydroRefreshMin });
    const arr = Array.isArray(res.data) ? res.data : [res.data];
    arr.forEach((r, j) => {
      out.set(group[j].id, r.daily.time.map((d, k) => ({
        date: d,
        dischargeM3s: r.daily.river_discharge[k],
        kind: d <= today ? 'reanalysis' : 'forecast',
      })));
    });
  }
  return out;
}
