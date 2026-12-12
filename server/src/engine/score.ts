import { SPECIES_BY_ID, type Species, type TackleRule } from '../domain/species.ts';
import type { HourConditions, LocationCtx } from './conditions.ts';
import {
  anglerPressureFactor, clarityFactor, iceFactor, isThunder, lightFactor, precipFactor,
  pressureFactor, reportsFactor, seasonFactor, solunarFactor, waterTempFactor, windFactor,
  type FactorResult,
} from './factors.ts';
import { msg, render, t, type Lang, type Msg } from '../i18n/messages.ts';

export const MODEL_VERSION = 'fi-heuristic-1.0.0';

export interface LocationSpecies { speciesId: string; abundance: number; evidence: string }
export interface ReportStats { [speciesId: string]: { s: number; f: number } }

export interface SpeciesScore {
  id: string;
  score: number;      // 0..100
  activity: number;   // 0..1 environmental suitability before abundance
  factors: FactorResult[];
}

export interface HourPrediction {
  ts: string;
  score: number;
  confidence: number;
  safety: Msg[];
  species: SpeciesScore[]; // sorted desc
}

export function scoreLabel(score: number, lang: Lang = 'en') {
  const k = score >= 90 ? 'excellent' : score >= 75 ? 'veryGood' : score >= 60 ? 'good' : score >= 40 ? 'moderate' : score >= 20 ? 'poor' : 'veryPoor';
  return t(lang, `score.${k}`);
}

export function confidenceLabel(c: number, lang: Lang = 'en') {
  return t(lang, c >= 0.7 ? 'conf.high' : c >= 0.5 ? 'conf.medium' : 'conf.low');
}

export function activityLabel(a: number, lang: Lang = 'en') {
  return t(lang, a >= 0.8 ? 'act.high' : a >= 0.6 ? 'act.moderate' : a >= 0.4 ? 'act.low' : 'act.veryLow');
}

function geoMean(fs: FactorResult[]) {
  let num = 0, den = 0;
  for (const x of fs) { if (x.weight <= 0) continue; num += x.weight * Math.log(x.value); den += x.weight; }
  return den > 0 ? Math.exp(num / den) : 0;
}

export function speciesFactors(s: Species, loc: LocationCtx, c: HourConditions, rep?: { s: number; f: number }): FactorResult[] {
  return [
    waterTempFactor(s, c.waterTempC),
    seasonFactor(s, c.local.month, c.local.day),
    lightFactor(s, c.astro.sunAltDeg, c.w.cloudPct),
    pressureFactor(s, c.pressureTrend3h, c.pressureTrend24h),
    windFactor(s, loc.type, c.w.windMs, c.w.gustMs),
    precipFactor(s, c.w.precipMm, c.w.weatherCode),
    clarityFactor(s, loc.type, c),
    solunarFactor(s, c.astro.solunar),
    iceFactor(s, c.ice),
    anglerPressureFactor(loc.popularity, c.local.dow, c.local.hour),
    reportsFactor(rep?.s ?? 0, rep?.f ?? 0),
  ];
}

export interface ConfidenceInputs {
  weatherSource: 'primary' | 'fallback';
  weatherAgeMin: number;
  hasDischarge: boolean;
  reportsCount: number;
}

export function confidenceFor(loc: LocationCtx, c: HourConditions, topEvidence: string, ci: ConfidenceInputs) {
  const L = c.leadHours;
  const lead = L <= 1 ? 0.9 : L <= 24 ? 0.85 : L <= 72 ? 0.75 : L <= 168 ? 0.6 : 0.42;
  const water = c.waterTempC == null ? 0.3 : 0.6; // modeled only (no in-situ sensors yet)
  const hydro = loc.type === 'river' ? (ci.hasDischarge ? 0.75 : 0.45) : 0.65;
  const evidence = topEvidence === 'verified' ? 0.95 : topEvidence === 'literature' ? 0.8 : topEvidence === 'community' ? 0.7 : 0.5;
  const reports = 0.5 + 0.5 * Math.min(1, ci.reportsCount / 20);
  let conf = 0.35 * lead + 0.15 * water + 0.15 * hydro + 0.2 * evidence + 0.15 * reports;
  if (ci.weatherSource === 'fallback') conf *= 0.92;
  if (ci.weatherAgeMin > 180) conf *= 0.8;
  return Math.round(conf * 100) / 100;
}

export function scoreHour(
  loc: LocationCtx,
  speciesHere: LocationSpecies[],
  c: HourConditions,
  reports: ReportStats,
  ci: ConfidenceInputs,
  speciesFilter?: string,
): HourPrediction {
  const species: SpeciesScore[] = [];
  for (const ls of speciesHere) {
    if (speciesFilter && ls.speciesId !== speciesFilter) continue;
    const s = SPECIES_BY_ID.get(ls.speciesId);
    if (!s) continue;
    const factors = speciesFactors(s, loc, c, reports[s.id]);
    const activity = geoMean(factors);
    const score = 100 * activity * (0.6 + 0.4 * ls.abundance);
    species.push({ id: s.id, score: Math.round(score * 10) / 10, activity: Math.round(activity * 1000) / 1000, factors });
  }
  species.sort((a, b) => b.score - a.score);

  const safety: Msg[] = [];
  const dangerous = isThunder(c.w.weatherCode) || (c.w.gustMs ?? 0) >= 17;
  if (isThunder(c.w.weatherCode)) safety.push(msg('safety.thunder'));
  if ((c.w.gustMs ?? 0) >= 17) safety.push(msg('safety.gusts', { g: Math.round(c.w.gustMs!) }));
  if (c.ice) safety.push(msg('safety.ice'));

  let score = 0;
  if (species.length) {
    const top3 = species.slice(0, 3);
    score = 0.8 * species[0].score + 0.2 * (top3.reduce((a, b) => a + b.score, 0) / top3.length);
  }
  if (dangerous) score = Math.min(score, 25);

  const topEvidence = species.length ? speciesHere.find((x) => x.speciesId === species[0].id)?.evidence ?? 'assumed' : 'assumed';
  return {
    ts: c.ts,
    score: Math.round(score * 10) / 10,
    confidence: confidenceFor(loc, c, topEvidence, ci),
    safety,
    species,
  };
}

// ── Explanations & recommendations ───────────────────────────────────────────

export function explain(sp: SpeciesScore, lang: Lang = 'en') {
  const r = explainMsgs(sp);
  return { positive: r.positive.map((m) => render(lang, m)), negative: r.negative.map((m) => render(lang, m)) };
}

function explainMsgs(sp: SpeciesScore) {
  const ranked = sp.factors
    .filter((x) => x.weight > 0)
    .map((x) => ({ ...x, impact: x.weight * Math.log(x.value) })) as (FactorResult & { impact: number })[];
  const positive = ranked.filter((x) => x.value >= 0.9 && x.tone !== 'neutral').sort((a, b) => b.weight - a.weight).slice(0, 4).map((x) => x.note);
  const negative = ranked.filter((x) => x.value < 0.75).sort((a, b) => a.impact - b.impact).slice(0, 4).map((x) => x.note);
  return { positive, negative };
}

/** Index of the first tackle rule that matches current conditions (rules are ordered specific → general). */
export function pickTackle(s: Species, c: { waterTempC: number | null; turbidity: number; ice: boolean; night: boolean; month: number }): number {
  const t = c.waterTempC ?? 12;
  for (let i = 0; i < s.tackle.length; i++) {
    const r: TackleRule = s.tackle[i];
    const w = r.when;
    if (!w) return i;
    if (w.ice !== undefined && w.ice !== c.ice) continue;
    if (w.murky !== undefined && w.murky !== c.turbidity > 0.4) continue;
    if (w.night !== undefined && w.night !== c.night) continue;
    if (w.tempMin !== undefined && t < w.tempMin) continue;
    if (w.tempMax !== undefined && t > w.tempMax) continue;
    if (w.months && !w.months.includes(c.month)) continue;
    return i;
  }
  return s.tackle.length - 1;
}

export interface Window { start: string; end: string; peak: number }

/** Contiguous windows where score is within a tolerance of the peak (default: 7 % of peak, min 3 pts). */
export function bestWindows(hours: { ts: string; score: number }[], tol?: number, max = 2): Window[] {
  if (!hours.length) return [];
  const peak = Math.max(...hours.map((h) => h.score));
  tol ??= Math.max(3, peak * 0.07);
  const windows: Window[] = [];
  let cur: { s: number; e: number; p: number } | null = null;
  hours.forEach((h, i) => {
    if (h.score >= peak - tol) {
      if (!cur) cur = { s: i, e: i, p: h.score };
      else { cur.e = i; cur.p = Math.max(cur.p, h.score); }
    } else if (cur) { windows.push({ start: hours[cur.s].ts, end: hours[cur.e].ts, peak: cur.p }); cur = null; }
  });
  if (cur) { const c = cur as { s: number; e: number; p: number }; windows.push({ start: hours[c.s].ts, end: hours[c.e].ts, peak: c.p }); }
  return windows.sort((a, b) => b.peak - a.peak).slice(0, max);
}
