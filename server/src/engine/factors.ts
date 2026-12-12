import type { Species, WaterType } from '../domain/species.ts';
import type { HourConditions } from './conditions.ts';
import { clamp01 } from './conditions.ts';

export type FactorId =
  | 'water_temp' | 'season' | 'light' | 'pressure' | 'wind' | 'precip'
  | 'clarity' | 'solunar' | 'ice' | 'angler_pressure' | 'reports';

export interface FactorResult {
  id: FactorId; value: number; weight: number; note: string;
  /** 'neutral' marks a high value that merely means "nothing wrong" — not worth listing as a positive. */
  tone?: 'neutral';
}

const FLOOR = 0.05;
const f = (v: number) => Math.max(FLOOR, Math.min(1, v));
const r1 = (x: number) => Math.round(x * 10) / 10;

export const isThunder = (code: number | null) => code != null && code >= 95;

export function waterTempFactor(s: Species, t: number | null): FactorResult {
  const { optLo, optHi, sigmaCold, sigmaWarm } = s.temp;
  if (t == null) return { id: 'water_temp', value: 0.7, weight: 3, note: 'Water temperature unknown' };
  let v = 1;
  if (t < optLo) v = Math.exp(-((optLo - t) ** 2) / (2 * sigmaCold ** 2));
  else if (t > optHi) v = Math.exp(-((t - optHi) ** 2) / (2 * sigmaWarm ** 2));
  const rel = t < optLo ? 'below' : t > optHi ? 'above' : 'within';
  return { id: 'water_temp', value: f(v), weight: 3, note: `Water ~${r1(t)}°C (modeled), ${rel} ${s.nameEn.toLowerCase()} optimum ${optLo}–${optHi}°C` };
}

export function seasonFactor(s: Species, month: number, day: number): FactorResult {
  // Interpolate between mid-month values for a smooth seasonal curve.
  const pos = month - 1 + (day - 15) / 30;
  const i0 = ((Math.floor(pos) % 12) + 12) % 12;
  const i1 = (i0 + 1) % 12;
  const frac = pos - Math.floor(pos);
  const v = s.monthly[i0] * (1 - frac) + s.monthly[i1] * frac;
  const spawning = s.spawnMonths.includes(month);
  const note = spawning
    ? `Spawning season for ${s.nameEn.toLowerCase()} — feeding reduced`
    : v >= 0.8 ? `Peak seasonal feeding period for ${s.nameEn.toLowerCase()}`
    : v >= 0.55 ? 'Seasonally active period' : 'Seasonally low activity';
  return { id: 'season', value: f(v), weight: 2.5, note };
}

export function lightFactor(s: Species, sunAlt: number, cloud: number | null): FactorResult {
  const { night, twilight, day } = s.light;
  const cloudFrac = (cloud ?? 50) / 100;
  const dayAdj = day + (twilight - day) * s.overcastBonus * cloudFrac;
  let v: number, phase: string;
  if (sunAlt < -12) { v = night; phase = 'Night'; }
  else if (sunAlt < -6) { const k = (sunAlt + 12) / 6; v = night + (twilight - night) * k; phase = 'Late twilight'; }
  else if (sunAlt <= 10) { v = twilight; phase = 'Dawn/dusk twilight'; }
  else if (sunAlt <= 20) { const k = (sunAlt - 10) / 10; v = twilight + (dayAdj - twilight) * k; phase = 'Low sun'; }
  else { v = dayAdj; phase = cloudFrac > 0.7 ? 'Daytime, overcast' : 'Daytime, bright'; }
  return { id: 'light', value: f(v), weight: 2, note: `${phase} — ${v >= 0.85 ? 'prime' : v >= 0.55 ? 'fair' : 'poor'} light window for this species` };
}

export function pressureFactor(s: Species, dp3: number | null, dp24: number | null): FactorResult {
  if (dp24 == null) return { id: 'pressure', value: 0.85, weight: 1.5, note: 'Pressure trend unavailable' };
  let raw = 0.9, note = `Pressure stable (${dp24 >= 0 ? '+' : ''}${r1(dp24)} hPa/24h)`;
  if (dp24 <= -0.5 && dp24 >= -4) { raw = 1; note = `Slowly falling pressure (${r1(dp24)} hPa/24h) — fish often feed`; }
  if (dp24 > 1.5) { raw = 0.9 - 0.5 * clamp01((dp24 - 1.5) / 4); note = `Rising pressure after a front (+${r1(dp24)} hPa/24h) — bite often slows`; }
  if (dp24 < -4) { raw = 0.9 - 0.4 * clamp01((-dp24 - 4) / 6); note = `Sharp pressure drop (${r1(dp24)} hPa/24h) — unsettled`; }
  if (dp3 != null && dp3 <= -1.5 && dp3 > -3) { raw = Math.max(raw, 0.95); note = `Pressure falling ahead of a front (${r1(dp3)} hPa/3h) — short feeding spell likely`; }
  if (dp3 != null && dp3 <= -3) { raw = Math.min(raw, 0.65); note = `Rapid pressure fall (${r1(dp3)} hPa/3h) — storm risk`; }
  const v = 1 - s.pressureSensitivity * (1 - raw);
  return { id: 'pressure', value: f(v), weight: 1.5, note };
}

export function windFactor(s: Species, type: WaterType, wind: number | null, gust: number | null): FactorResult {
  if (wind == null) return { id: 'wind', value: 0.85, weight: 1, note: 'Wind unknown' };
  let v: number;
  if (type === 'river') v = wind < 8 ? 1 : 1 - 0.07 * (wind - 8);
  else if (s.windPref === 'calm') v = wind <= 3 ? 1 : 1 - 0.08 * (wind - 3);
  else if (s.windPref === 'moderate') v = wind < 1.5 ? 0.82 : wind <= 6 ? 1 : 1 - 0.09 * (wind - 6);
  else v = wind <= 8 ? 1 : 1 - 0.08 * (wind - 8);
  const g = gust ?? wind;
  const note = g >= 17 ? `Dangerous gusts ${r1(g)} m/s` :
    wind >= 10 ? `Strong wind ${r1(wind)} m/s` :
    wind >= 1.5 && wind <= 6 && type !== 'river' ? `Moderate wind ${r1(wind)} m/s — ripple and oxygenation help` :
    `Wind ${r1(wind)} m/s`;
  return { id: 'wind', value: f(v), weight: 1, note };
}

export function precipFactor(s: Species, mm: number | null, code: number | null): FactorResult {
  if (isThunder(code)) return { id: 'precip', value: 0.25, weight: 1.5, note: 'Thunderstorm — unsafe, especially with carbon rods near water' };
  const p = mm ?? 0;
  let v = 1, note = 'No precipitation';
  if (p > 0 && p <= 2) { v = 1; note = `Light rain ${r1(p)} mm/h`; }
  else if (p > 2 && p <= 5) { v = 0.8; note = `Moderate rain ${r1(p)} mm/h`; }
  else if (p > 5) { v = 0.55; note = `Heavy rain ${r1(p)} mm/h`; }
  if (code != null && code >= 71 && code <= 77) { v = Math.min(v, 0.85); note = 'Snowfall'; }
  return { id: 'precip', value: f(v), weight: 1, note, tone: p === 0 ? 'neutral' : undefined };
}

export function clarityFactor(s: Species, type: WaterType, c: HourConditions): FactorResult {
  const t = c.turbidity;
  const lowFlow = c.dischargeRatio != null ? clamp01((0.6 - c.dischargeRatio) / 0.4) : 0;
  const v = 1 - t * s.clarityPref * 0.7 + t * s.floodTolerance * 0.15 - lowFlow * 0.2 * s.clarityPref;
  const weight = type === 'river' ? 1.5 : 0.7;
  let note: string;
  if (c.dischargeRatio != null) {
    const pct = Math.round((c.dischargeRatio - 1) * 100);
    note = t > 0.4 ? `High, coloured water (discharge ${pct >= 0 ? '+' : ''}${pct}% vs 60-day median)`
      : lowFlow > 0.3 ? `Low flow (discharge ${pct}% vs median) — clear, spooky fish`
      : `Normal flow (discharge ${pct >= 0 ? '+' : ''}${pct}% vs median)`;
  } else {
    note = t > 0.4 ? `Likely turbid after ${Math.round(c.rain72h)} mm rain in 72h` : `Rain last 72h: ${Math.round(c.rain72h)} mm — clarity likely normal`;
  }
  return { id: 'clarity', value: f(clamp01(v)), weight, note, tone: c.dischargeRatio == null && t <= 0.4 ? 'neutral' : undefined };
}

export function solunarFactor(s: Species, solunar: number): FactorResult {
  const v = 1 - s.moonSensitivity * 0.25 * (1 - solunar);
  const note = solunar > 0.7 ? 'Solunar major/minor period' : 'Outside solunar periods';
  return { id: 'solunar', value: f(v), weight: 0.5, note, tone: solunar > 0.7 ? undefined : 'neutral' };
}

export function iceFactor(s: Species, ice: boolean): FactorResult {
  if (!ice) return { id: 'ice', value: 1, weight: 0, note: 'Open water' };
  return s.iceFishing
    ? { id: 'ice', value: 0.75, weight: 3, note: 'Likely ice cover — ice fishing only; check ice thickness' }
    : { id: 'ice', value: 0.08, weight: 3, note: 'Likely ice cover — this species is rarely caught through ice' };
}

export function anglerPressureFactor(popularity: number, dow: number, hour: number): FactorResult {
  const weekend = dow === 0 || dow === 6;
  const daytime = hour >= 9 && hour <= 18;
  const k = weekend && daytime ? 0.15 : weekend ? 0.07 : 0.03;
  const v = 1 - k * popularity;
  return { id: 'angler_pressure', value: f(v), weight: 0.5, note: weekend ? 'Weekend — more anglers at popular spots' : 'Weekday — lower angler pressure', tone: weekend ? 'neutral' : undefined };
}

/** Beta-Binomial posterior from verified reports for this species at this location. */
export function reportsFactor(successes: number, failures: number): FactorResult {
  const a = 2 + successes, b = 2 + failures;
  const mean = a / (a + b);
  const n = successes + failures;
  const v = 0.85 + 0.3 * (mean - 0.5);
  return {
    id: 'reports', value: f(Math.min(1, v)), weight: n > 0 ? 1 : 0,
    note: n > 0 ? `${successes}/${n} recent verified reports successful` : 'No verified reports yet',
  };
}
