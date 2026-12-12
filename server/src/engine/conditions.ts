import type { HourlyWeather } from '../providers/weather.ts';
import type { WaterType } from '../domain/species.ts';
import { astroAt, type AstroHour } from '../providers/astronomy.ts';

/** Georgia is UTC+4 all year (no DST). */
export const TZ_OFFSET_H = 4;

export interface LocationCtx {
  id: string;
  type: WaterType;
  elev: number;
  lat: number;
  lon: number;
  popularity: number;
}

export interface HourConditions {
  ts: string;
  local: { hour: number; month: number; day: number; dow: number; date: string };
  w: HourlyWeather;
  pressureTrend3h: number | null;
  pressureTrend24h: number | null;
  rain24h: number;
  rain72h: number;
  waterTempC: number | null;
  ice: boolean;
  dischargeRatio: number | null;
  /** 0..1 estimated turbidity from discharge anomaly or rainfall runoff. */
  turbidity: number;
  astro: AstroHour;
  leadHours: number;
}

export function localParts(ts: string) {
  const d = new Date(Date.parse(ts) + TZ_OFFSET_H * 3600_000);
  return { hour: d.getUTCHours(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay(), date: d.toISOString().slice(0, 10) };
}

// ── Water temperature (modeled) ──────────────────────────────────────────────
// Mohseni et al. (1998) logistic air→water model on a smoothed air temperature.
// Smoothing window encodes thermal inertia; alpha (max) encodes source type
// (snowmelt-fed mountain rivers stay cold). Output is labeled `modeled` everywhere.

interface MohseniParams { windowH: number; alpha: number; beta: number; gamma: number; mu: number }

export function waterModelParams(type: WaterType, elev: number): MohseniParams {
  switch (type) {
    case 'river':
      return elev > 900
        ? { windowH: 72, alpha: 16, beta: 14, gamma: 0.2, mu: 1 }
        : { windowH: 72, alpha: 26, beta: 14, gamma: 0.19, mu: 1.5 };
    case 'pond': return { windowH: 120, alpha: 29, beta: 13, gamma: 0.2, mu: 1 };
    case 'lake': return { windowH: 288, alpha: 28, beta: 13.5, gamma: 0.19, mu: 2 };
    case 'reservoir': return { windowH: 336, alpha: 26, beta: 13.5, gamma: 0.18, mu: 3 };
    case 'mountain_lake': return { windowH: 336, alpha: 20, beta: 12, gamma: 0.22, mu: 0.5 };
  }
}

export function mohseni(airSmoothed: number, p: MohseniParams) {
  return p.mu + (p.alpha - p.mu) / (1 + Math.exp(p.gamma * (p.beta - airSmoothed)));
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/**
 * Build per-hour conditions for a location from a chronologically sorted hourly series.
 * `dischargeByDate` holds daily discharge (m³/s) for rivers, if available.
 */
export function buildConditions(
  loc: LocationCtx,
  series: HourlyWeather[],
  dischargeByDate: Map<string, number | null> | null,
  nowMs = Date.now(),
): HourConditions[] {
  const p = waterModelParams(loc.type, loc.elev);
  const out: HourConditions[] = [];

  // 30-day median discharge as baseline for anomaly.
  let dischargeBaseline: number | null = null;
  if (dischargeByDate && dischargeByDate.size) {
    const vals = [...dischargeByDate.values()].filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
    if (vals.length >= 10) dischargeBaseline = vals[Math.floor(vals.length / 2)];
  }

  // Rolling sums via prefix arrays.
  const temps = series.map((h) => h.tempC);
  const precip = series.map((h) => h.precipMm ?? 0);
  const prefP = [0];
  for (const v of precip) prefP.push(prefP[prefP.length - 1] + v);
  const prefT = [0], prefTn = [0];
  for (const t of temps) { prefT.push(prefT[prefT.length - 1] + (t ?? 0)); prefTn.push(prefTn[prefTn.length - 1] + (t == null ? 0 : 1)); }

  for (let i = 0; i < series.length; i++) {
    const w = series[i];
    const lo = Math.max(0, i - p.windowH + 1);
    const n = prefTn[i + 1] - prefTn[lo];
    const airSmoothed = n > 0 ? (prefT[i + 1] - prefT[lo]) / n : null;
    const iceWindowLo = Math.max(0, i - 240 + 1);
    const nIce = prefTn[i + 1] - prefTn[iceWindowLo];
    const air10d = nIce > 0 ? (prefT[i + 1] - prefT[iceWindowLo]) / nIce : null;

    const stillWater = loc.type !== 'river';
    const ice = stillWater && air10d != null && air10d < (loc.type === 'mountain_lake' ? -2 : -4);
    let waterTempC = airSmoothed == null ? null : Math.max(0.5, mohseni(airSmoothed, p));
    if (ice && waterTempC != null) waterTempC = Math.min(waterTempC, 2);

    const pAt = (k: number) => (k >= 0 ? series[k]?.pressureHpa ?? null : null);
    const p0 = w.pressureHpa;
    const p3 = pAt(i - 3), p24 = pAt(i - 24);
    const rain24h = prefP[i + 1] - prefP[Math.max(0, i - 23)];
    const rain72h = prefP[i + 1] - prefP[Math.max(0, i - 71)];

    const local = localParts(w.ts);
    let dischargeRatio: number | null = null;
    if (dischargeByDate && dischargeBaseline) {
      const q = dischargeByDate.get(w.ts.slice(0, 10));
      if (q != null) dischargeRatio = q / dischargeBaseline;
    }

    let turbidity: number;
    if (dischargeRatio != null) turbidity = clamp01((dischargeRatio - 1.3) / 1.7);
    else if (loc.type === 'river') turbidity = clamp01((rain72h - 15) / 40);
    else turbidity = 0.6 * clamp01((rain72h - 25) / 60);

    const ms = Date.parse(w.ts);
    out.push({
      ts: w.ts,
      local,
      w,
      pressureTrend3h: p0 != null && p3 != null ? p0 - p3 : null,
      pressureTrend24h: p0 != null && p24 != null ? p0 - p24 : null,
      rain24h,
      rain72h,
      waterTempC,
      ice,
      dischargeRatio,
      turbidity,
      astro: astroAt(new Date(ms), loc.lat, loc.lon),
      leadHours: (ms - nowMs) / 3600_000,
    });
  }
  return out;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export { sum };
