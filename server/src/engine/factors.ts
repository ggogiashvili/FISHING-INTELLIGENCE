import type { Species, WaterType } from '../domain/species.ts';
import type { HourConditions } from './conditions.ts';
import { clamp01 } from './conditions.ts';
import { msg, type Msg } from '../i18n/messages.ts';

export type FactorId =
  | 'water_temp' | 'season' | 'light' | 'pressure' | 'wind' | 'precip'
  | 'clarity' | 'solunar' | 'ice' | 'angler_pressure' | 'reports';

export interface FactorResult {
  id: FactorId; value: number; weight: number;
  /** Structured, translatable explanation. */
  note: Msg;
  /** 'neutral' marks a high value that merely means "nothing wrong" — not worth listing as a positive. */
  tone?: 'neutral';
}

const FLOOR = 0.05;
const f = (v: number) => Math.max(FLOOR, Math.min(1, v));
const r1 = (x: number) => Math.round(x * 10) / 10;

export const isThunder = (code: number | null) => code != null && code >= 95;

export function waterTempFactor(s: Species, t: number | null): FactorResult {
  const { optLo, optHi, sigmaCold, sigmaWarm } = s.temp;
  if (t == null) return { id: 'water_temp', value: 0.7, weight: 3, note: msg('wt.unknown') };
  let v = 1;
  if (t < optLo) v = Math.exp(-((optLo - t) ** 2) / (2 * sigmaCold ** 2));
  else if (t > optHi) v = Math.exp(-((t - optHi) ** 2) / (2 * sigmaWarm ** 2));
  const rel = t < optLo ? '@wt.below' : t > optHi ? '@wt.above' : '@wt.within';
  return { id: 'water_temp', value: f(v), weight: 3, note: msg('wt.note', { t: r1(t), rel, sp: s.id, lo: optLo, hi: optHi }) };
}

export function seasonFactor(s: Species, month: number, day: number): FactorResult {
  // Interpolate between mid-month values for a smooth seasonal curve.
  const pos = month - 1 + (day - 15) / 30;
  const i0 = ((Math.floor(pos) % 12) + 12) % 12;
  const i1 = (i0 + 1) % 12;
  const frac = pos - Math.floor(pos);
  const v = s.monthly[i0] * (1 - frac) + s.monthly[i1] * frac;
  const note = s.spawnMonths.includes(month) ? msg('season.spawn', { sp: s.id })
    : v >= 0.8 ? msg('season.peak', { sp: s.id })
    : v >= 0.55 ? msg('season.active') : msg('season.low');
  return { id: 'season', value: f(v), weight: 2.5, note };
}

export function lightFactor(s: Species, sunAlt: number, cloud: number | null): FactorResult {
  const { night, twilight, day } = s.light;
  const cloudFrac = (cloud ?? 50) / 100;
  const dayAdj = day + (twilight - day) * s.overcastBonus * cloudFrac;
  let v: number, phase: string;
  if (sunAlt < -12) { v = night; phase = 'night'; }
  else if (sunAlt < -6) { const k = (sunAlt + 12) / 6; v = night + (twilight - night) * k; phase = 'lateTwilight'; }
  else if (sunAlt <= 10) { v = twilight; phase = 'twilight'; }
  else if (sunAlt <= 20) { const k = (sunAlt - 10) / 10; v = twilight + (dayAdj - twilight) * k; phase = 'lowSun'; }
  else { v = dayAdj; phase = cloudFrac > 0.7 ? 'dayOvercast' : 'dayBright'; }
  const quality = v >= 0.85 ? 'prime' : v >= 0.55 ? 'fair' : 'poor';
  return { id: 'light', value: f(v), weight: 2, note: msg('light.note', { phase: `@phase.${phase}`, quality: `@quality.${quality}` }) };
}

export function pressureFactor(s: Species, dp3: number | null, dp24: number | null): FactorResult {
  if (dp24 == null) return { id: 'pressure', value: 0.85, weight: 1.5, note: msg('pressure.unknown') };
  let raw = 0.9, note = msg('pressure.stable', { d: r1(dp24) });
  if (dp24 <= -0.5 && dp24 >= -4) { raw = 1; note = msg('pressure.slowFall', { d: r1(dp24) }); }
  if (dp24 > 1.5) { raw = 0.9 - 0.5 * clamp01((dp24 - 1.5) / 4); note = msg('pressure.rise', { d: r1(dp24) }); }
  if (dp24 < -4) { raw = 0.9 - 0.4 * clamp01((-dp24 - 4) / 6); note = msg('pressure.sharpDrop', { d: r1(dp24) }); }
  if (dp3 != null && dp3 <= -1.5 && dp3 > -3) { raw = Math.max(raw, 0.95); note = msg('pressure.preFront', { d: r1(dp3) }); }
  if (dp3 != null && dp3 <= -3) { raw = Math.min(raw, 0.65); note = msg('pressure.rapidFall', { d: r1(dp3) }); }
  const v = 1 - s.pressureSensitivity * (1 - raw);
  return { id: 'pressure', value: f(v), weight: 1.5, note };
}

export function windFactor(s: Species, type: WaterType, wind: number | null, gust: number | null): FactorResult {
  if (wind == null) return { id: 'wind', value: 0.85, weight: 1, note: msg('wind.unknown') };
  let v: number;
  if (type === 'river') v = wind < 8 ? 1 : 1 - 0.07 * (wind - 8);
  else if (s.windPref === 'calm') v = wind <= 3 ? 1 : 1 - 0.08 * (wind - 3);
  else if (s.windPref === 'moderate') v = wind < 1.5 ? 0.82 : wind <= 6 ? 1 : 1 - 0.09 * (wind - 6);
  else v = wind <= 8 ? 1 : 1 - 0.08 * (wind - 8);
  const g = gust ?? wind;
  const note = g >= 17 ? msg('wind.gusts', { g: r1(g) }) :
    wind >= 10 ? msg('wind.strong', { w: r1(wind) }) :
    wind >= 1.5 && wind <= 6 && type !== 'river' ? msg('wind.moderate', { w: r1(wind) }) :
    msg('wind.plain', { w: r1(wind) });
  return { id: 'wind', value: f(v), weight: 1, note };
}

export function precipFactor(s: Species, mm: number | null, code: number | null): FactorResult {
  if (isThunder(code)) return { id: 'precip', value: 0.25, weight: 1.5, note: msg('precip.thunder') };
  const p = mm ?? 0;
  let v = 1, note = msg('precip.none');
  if (p > 0 && p <= 2) { v = 1; note = msg('precip.light', { p: r1(p) }); }
  else if (p > 2 && p <= 5) { v = 0.8; note = msg('precip.moderate', { p: r1(p) }); }
  else if (p > 5) { v = 0.55; note = msg('precip.heavy', { p: r1(p) }); }
  if (code != null && code >= 71 && code <= 77) { v = Math.min(v, 0.85); note = msg('precip.snow'); }
  return { id: 'precip', value: f(v), weight: 1, note, tone: p === 0 ? 'neutral' : undefined };
}

export function clarityFactor(s: Species, type: WaterType, c: HourConditions): FactorResult {
  const t = c.turbidity;
  const lowFlow = c.dischargeRatio != null ? clamp01((0.6 - c.dischargeRatio) / 0.4) : 0;
  const v = 1 - t * s.clarityPref * 0.7 + t * s.floodTolerance * 0.15 - lowFlow * 0.2 * s.clarityPref;
  const weight = type === 'river' ? 1.5 : 0.7;
  let note: Msg;
  if (c.dischargeRatio != null) {
    const pct = Math.round((c.dischargeRatio - 1) * 100);
    note = t > 0.4 ? msg('clarity.high', { pct: (pct >= 0 ? '+' : '') + pct })
      : lowFlow > 0.3 ? msg('clarity.low', { pct: String(pct) })
      : msg('clarity.normal', { pct: (pct >= 0 ? '+' : '') + pct });
  } else {
    note = t > 0.4 ? msg('clarity.turbidRain', { r: Math.round(c.rain72h) }) : msg('clarity.rainNormal', { r: Math.round(c.rain72h) });
  }
  return { id: 'clarity', value: f(clamp01(v)), weight, note, tone: c.dischargeRatio == null && t <= 0.4 ? 'neutral' : undefined };
}

export function solunarFactor(s: Species, solunar: number): FactorResult {
  const v = 1 - s.moonSensitivity * 0.25 * (1 - solunar);
  return { id: 'solunar', value: f(v), weight: 0.5, note: msg(solunar > 0.7 ? 'solunar.on' : 'solunar.off'), tone: solunar > 0.7 ? undefined : 'neutral' };
}

export function iceFactor(s: Species, ice: boolean): FactorResult {
  if (!ice) return { id: 'ice', value: 1, weight: 0, note: msg('ice.open') };
  return s.iceFishing
    ? { id: 'ice', value: 0.75, weight: 3, note: msg('ice.yes') }
    : { id: 'ice', value: 0.08, weight: 3, note: msg('ice.no') };
}

export function anglerPressureFactor(popularity: number, dow: number, hour: number): FactorResult {
  const weekend = dow === 0 || dow === 6;
  const daytime = hour >= 9 && hour <= 18;
  const k = weekend && daytime ? 0.15 : weekend ? 0.07 : 0.03;
  const v = 1 - k * popularity;
  return { id: 'angler_pressure', value: f(v), weight: 0.5, note: msg(weekend ? 'angler.weekend' : 'angler.weekday'), tone: weekend ? 'neutral' : undefined };
}

/** Beta-Binomial posterior from verified reports for this species at this location. */
export function reportsFactor(successes: number, failures: number): FactorResult {
  const a = 2 + successes, b = 2 + failures;
  const mean = a / (a + b);
  const n = successes + failures;
  const v = 0.85 + 0.3 * (mean - 0.5);
  return {
    id: 'reports', value: f(Math.min(1, v)), weight: n > 0 ? 1 : 0,
    note: n > 0 ? msg('reports.some', { s: successes, n }) : msg('reports.none'),
  };
}
