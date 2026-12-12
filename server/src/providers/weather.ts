import { getJson, registerSource } from './http.ts';
import { config } from '../config.ts';

export interface HourlyWeather {
  ts: string; // ISO hour, UTC
  tempC: number | null;
  humidity: number | null;
  pressureHpa: number | null;
  cloudPct: number | null;
  precipMm: number | null;
  windMs: number | null;
  windDir: number | null;
  gustMs: number | null;
  weatherCode: number | null; // WMO code
}

export interface Point { id: string; lat: number; lon: number; elev: number }

export interface WeatherProvider {
  id: string;
  /** Returns hourly series per location id. May cover only part of the requested horizon. */
  fetchHourly(points: Point[]): Promise<{ series: Map<string, HourlyWeather[]>; fetchedAt: string; fromCache: boolean }>;
}

const HOURLY_VARS = 'temperature_2m,relative_humidity_2m,pressure_msl,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code';

registerSource({ id: 'open-meteo', name: 'Open-Meteo Forecast (best-match incl. ECMWF IFS, ICON, GFS)', domain: 'weather', url: 'https://open-meteo.com', license: 'CC BY 4.0' });
registerSource({ id: 'met-norway', name: 'MET Norway Locationforecast 2.0', domain: 'weather', url: 'https://api.met.no', license: 'CC BY 4.0' });
registerSource({ id: 'open-meteo-archive', name: 'Open-Meteo Historical (ERA5 / ERA5-Land)', domain: 'archive', url: 'https://open-meteo.com/en/docs/historical-weather-api', license: 'CC BY 4.0' });

interface OMResponse {
  hourly: { time: string[] } & Record<string, (number | null)[]>;
}

function parseOM(r: OMResponse): HourlyWeather[] {
  const h = r.hourly;
  return h.time.map((t, i) => ({
    ts: new Date(t + 'Z').toISOString(),
    tempC: h.temperature_2m?.[i] ?? null,
    humidity: h.relative_humidity_2m?.[i] ?? null,
    pressureHpa: h.pressure_msl?.[i] ?? null,
    cloudPct: h.cloud_cover?.[i] ?? null,
    precipMm: h.precipitation?.[i] ?? null,
    windMs: h.wind_speed_10m?.[i] ?? null,
    windDir: h.wind_direction_10m?.[i] ?? null,
    gustMs: h.wind_gusts_10m?.[i] ?? null,
    weatherCode: h.weather_code?.[i] ?? null,
  }));
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

const coords = (pts: Point[]) => ({
  lat: pts.map((p) => p.lat.toFixed(4)).join(','),
  lon: pts.map((p) => p.lon.toFixed(4)).join(','),
  elev: pts.map((p) => Math.round(p.elev)).join(','),
});

export const openMeteo: WeatherProvider = {
  id: 'open-meteo',
  async fetchHourly(points) {
    const series = new Map<string, HourlyWeather[]>();
    let fetchedAt = '';
    let fromCache = true;
    for (const group of chunk(points, 50)) {
      const c = coords(group);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&elevation=${c.elev}` +
        `&hourly=${HOURLY_VARS}&wind_speed_unit=ms&timezone=GMT&past_days=${config.pastDays}&forecast_days=${config.forecastDays}`;
      const res = await getJson<OMResponse | OMResponse[]>(url, { maxAgeMin: config.weatherRefreshMin });
      const arr = Array.isArray(res.data) ? res.data : [res.data];
      arr.forEach((r, i) => series.set(group[i].id, parseOM(r)));
      fetchedAt = res.fetchedAt;
      fromCache &&= res.fromCache;
    }
    return { series, fetchedAt, fromCache };
  },
};

/** ERA5 reanalysis for hindcasts. ~5-day publication lag. */
export async function fetchArchive(points: Point[], startDate: string, endDate: string) {
  const series = new Map<string, HourlyWeather[]>();
  for (const group of chunk(points, 10)) {
    const c = coords(group);
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${c.lat}&longitude=${c.lon}&elevation=${c.elev}` +
      `&start_date=${startDate}&end_date=${endDate}&hourly=${HOURLY_VARS}&wind_speed_unit=ms&timezone=GMT`;
    const res = await getJson<OMResponse | OMResponse[]>(url, { maxAgeMin: 24 * 60, timeoutMs: 90000 });
    const arr = Array.isArray(res.data) ? res.data : [res.data];
    arr.forEach((r, i) => series.set(group[i].id, parseOM(r)));
  }
  return series;
}

// ── MET Norway fallback ──────────────────────────────────────────────────────

interface MetResponse {
  properties: {
    timeseries: {
      time: string;
      data: {
        instant: { details: Record<string, number> };
        next_1_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number } };
        next_6_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number } };
      };
    }[];
  };
}

function symbolToWmo(sym?: string): number | null {
  if (!sym) return null;
  if (sym.includes('thunder')) return 95;
  if (sym.includes('heavyrain')) return 65;
  if (sym.includes('rain')) return 61;
  if (sym.includes('sleet')) return 68;
  if (sym.includes('snow')) return 71;
  if (sym.includes('fog')) return 45;
  if (sym.includes('cloudy')) return 3;
  if (sym.includes('partlycloudy')) return 2;
  if (sym.includes('fair')) return 1;
  if (sym.includes('clearsky')) return 0;
  return null;
}

export const metNorway: WeatherProvider = {
  id: 'met-norway',
  async fetchHourly(points) {
    const series = new Map<string, HourlyWeather[]>();
    let fetchedAt = '';
    let fromCache = true;
    for (const p of points) {
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}&altitude=${Math.round(p.elev)}`;
      const res = await getJson<MetResponse>(url, { maxAgeMin: config.weatherRefreshMin });
      fetchedAt = res.fetchedAt;
      fromCache &&= res.fromCache;
      const rows: HourlyWeather[] = [];
      for (const t of res.data.properties.timeseries) {
        // Only hourly steps; the 6-hourly tail is too coarse for diel scoring.
        if (!t.data.next_1_hours) continue;
        const d = t.data.instant.details;
        rows.push({
          ts: new Date(t.time).toISOString(),
          tempC: d.air_temperature ?? null,
          humidity: d.relative_humidity ?? null,
          pressureHpa: d.air_pressure_at_sea_level ?? null,
          cloudPct: d.cloud_area_fraction ?? null,
          precipMm: t.data.next_1_hours.details.precipitation_amount ?? null,
          windMs: d.wind_speed ?? null,
          windDir: d.wind_from_direction ?? null,
          gustMs: d.wind_speed_of_gust ?? null,
          weatherCode: symbolToWmo(t.data.next_1_hours.summary.symbol_code),
        });
      }
      series.set(p.id, rows);
    }
    return { series, fetchedAt, fromCache };
  },
};

export const WEATHER_PROVIDERS: WeatherProvider[] = [openMeteo, metNorway];
