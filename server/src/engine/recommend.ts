import { SPECIES_BY_ID } from '../domain/species.ts';
import { localParts } from './conditions.ts';
import type { LocationComputation } from './run.ts';
import { bestWindows, explain, pickTackle, scoreLabel } from './score.ts';

const hhmm = (iso: string) => {
  const p = localParts(iso);
  return `${String(p.hour).padStart(2, '0')}:00`;
};
const endHH = (iso: string) => {
  const p = localParts(iso);
  return `${String((p.hour + 1) % 24).padStart(2, '0')}:00`;
};

export interface Recommendation {
  headline: string;
  window: { start: string; end: string } | null;
  score: number;
  label: string;
  speciesId: string | null;
  bait: string[];
  technique: string | null;
  tackle: string | null;
  reasons: string[];
  cautions: string[];
  basis: 'forecast' | 'nowcast';
}

/**
 * Build a data-driven recommendation for a target local day (default today) from the engine
 * output. Every phrase is derived from computed factors — no free-form generation.
 */
export function recommendForDay(r: LocationComputation, dayOffset = 0, nowMs = Date.now()): Recommendation | null {
  const target = localParts(new Date(nowMs + dayOffset * 86400_000).toISOString()).date;
  const idx = r.preds.map((p, i) => i).filter((i) => {
    const lp = localParts(r.preds[i].ts);
    return lp.date === target && Date.parse(r.preds[i].ts) >= nowMs - 3600_000;
  });
  if (!idx.length) return null;
  const hours = idx.map((i) => ({ ts: r.preds[i].ts, score: r.preds[i].score }));
  const [win] = bestWindows(hours, undefined, 1);
  if (!win) return null;
  const peakI = idx.find((i) => r.preds[i].ts >= win.start && r.preds[i].score === win.peak) ?? idx[0];
  const p = r.preds[peakI];
  const c = r.conds[peakI];
  const top = p.species[0];
  if (!top) return null;
  const s = SPECIES_BY_ID.get(top.id)!;
  const tk = pickTackle(s, {
    waterTempC: c.waterTempC, turbidity: c.turbidity, ice: c.ice,
    night: c.astro.sunAltDeg < -6, month: c.local.month,
  });
  const ex = explain(top);
  const when = dayOffset === 0 ? 'today' : dayOffset === 1 ? 'tomorrow' : `on ${target}`;
  const spanH = (Date.parse(win.end) - Date.parse(win.start)) / 3600_000 + 1;
  const range = spanH > 6
    ? `fairly even ${hhmm(win.start)}–${endHH(win.end)}, peak around ${hhmm(p.ts)}`
    : `${hhmm(win.start)}–${endHH(win.end)}`;
  const headline = `Best opportunity ${when}: ${range} (${scoreLabel(p.score).toLowerCase()}, ${Math.round(p.score)}/100). ` +
    `Target ${s.nameEn.toLowerCase()} — ${tk.technique.toLowerCase()} with ${tk.bait.slice(0, 2).join(' or ')}.`;
  return {
    headline,
    window: { start: win.start, end: win.end },
    score: p.score,
    label: scoreLabel(p.score),
    speciesId: s.id,
    bait: tk.bait,
    technique: tk.technique,
    tackle: tk.tackle,
    reasons: ex.positive,
    cautions: [...p.safety, ...ex.negative],
    basis: c.leadHours <= 1 ? 'nowcast' : 'forecast',
  };
}
