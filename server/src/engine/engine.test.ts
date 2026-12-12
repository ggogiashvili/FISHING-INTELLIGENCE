import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES_BY_ID } from '../domain/species.ts';
import { waterTempFactor, pressureFactor, lightFactor } from './factors.ts';
import { mohseni, waterModelParams, buildConditions } from './conditions.ts';
import { scoreHour, bestWindows } from './score.ts';
import { fitLogistic } from './calibration.ts';
import type { HourlyWeather } from '../providers/weather.ts';

const trout = SPECIES_BY_ID.get('brown_trout')!;
const carp = SPECIES_BY_ID.get('common_carp')!;

test('species have different thermal preferences', () => {
  assert.ok(waterTempFactor(trout, 12).value > waterTempFactor(carp, 12).value);
  assert.ok(waterTempFactor(carp, 24).value > waterTempFactor(trout, 24).value);
  assert.equal(waterTempFactor(carp, 22).value, 1);
});

test('post-frontal pressure rise lowers sensitive species more', () => {
  const rise = pressureFactor(trout, 1, 7).value;
  const stable = pressureFactor(trout, 0, 0).value;
  assert.ok(rise < stable);
  assert.ok(pressureFactor(SPECIES_BY_ID.get('silver_carp')!, 1, 7).value > rise);
});

test('catfish prefers night, perch prefers day', () => {
  const cat = SPECIES_BY_ID.get('wels_catfish')!, perch = SPECIES_BY_ID.get('perch')!;
  assert.ok(lightFactor(cat, -30, 0).value > lightFactor(cat, 50, 0).value);
  assert.ok(lightFactor(perch, 50, 0).value > lightFactor(perch, -30, 0).value);
});

test('mohseni water model is bounded and monotonic', () => {
  const p = waterModelParams('lake', 500);
  assert.ok(mohseni(-10, p) < mohseni(10, p));
  assert.ok(mohseni(10, p) < mohseni(30, p));
  assert.ok(mohseni(45, p) <= p.alpha);
  const mtn = waterModelParams('river', 1200);
  assert.ok(mohseni(30, mtn) < mohseni(30, waterModelParams('river', 300)));
});

function synthSeries(tempC: number, hours = 24 * 16, start = Date.parse('2026-07-01T00:00:00Z')): HourlyWeather[] {
  return Array.from({ length: hours }, (_, i) => ({
    ts: new Date(start + i * 3600_000).toISOString(), tempC, humidity: 60, pressureHpa: 1015, cloudPct: 40,
    precipMm: 0, windMs: 3, windDir: 180, gustMs: 5, weatherCode: 1,
  }));
}

test('summer lake favours carp over trout; scores are bounded', () => {
  const loc = { id: 'x', type: 'lake' as const, elev: 500, lat: 41.7, lon: 44.8, popularity: 0.5 };
  const conds = buildConditions(loc, synthSeries(26), null, Date.parse('2026-07-15T00:00:00Z'));
  const c = conds[conds.length - 30];
  const p = scoreHour(loc, [{ speciesId: 'common_carp', abundance: 0.8, evidence: 'literature' }, { speciesId: 'brown_trout', abundance: 0.8, evidence: 'literature' }], c, {},
    { weatherSource: 'primary', weatherAgeMin: 10, hasDischarge: false, reportsCount: 0 });
  assert.equal(p.species[0].id, 'common_carp');
  assert.ok(p.score >= 0 && p.score <= 100);
  assert.ok(p.confidence > 0 && p.confidence < 1);
});

test('thunderstorm caps score', () => {
  const loc = { id: 'x', type: 'lake' as const, elev: 500, lat: 41.7, lon: 44.8, popularity: 0.5 };
  const s = synthSeries(22).map((h) => ({ ...h, weatherCode: 95 }));
  const conds = buildConditions(loc, s, null);
  const p = scoreHour(loc, [{ speciesId: 'common_carp', abundance: 1, evidence: 'literature' }], conds[conds.length - 1], {},
    { weatherSource: 'primary', weatherAgeMin: 10, hasDischarge: false, reportsCount: 0 });
  assert.ok(p.score <= 25);
  assert.ok(p.safety.length > 0);
});

test('bestWindows finds the peak block', () => {
  const hrs = [10, 20, 70, 72, 71, 30, 20, 68, 20].map((score, i) => ({ ts: `t${i}`, score }));
  const w = bestWindows(hrs, 6, 2);
  assert.equal(w[0].start, 't2');
  assert.equal(w[0].end, 't4');
  assert.equal(w[1].start, 't7');
});

test('logistic calibration recovers a positive slope', () => {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < 2000; i++) {
    const x = Math.random();
    xs.push(x);
    ys.push(Math.random() < 1 / (1 + Math.exp(-(-2 + 4 * x))) ? 1 : 0);
  }
  const { b, brier } = fitLogistic(xs, ys);
  assert.ok(b > 2.5 && b < 5.5, `slope ${b}`);
  assert.ok(brier < 0.25);
});
