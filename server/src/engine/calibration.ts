import { db, nowIso } from '../db/db.ts';
import { MODEL_VERSION } from './score.ts';

/**
 * Score → catch-probability calibration.
 *
 * A probability is only published when enough verified outcomes exist. Logistic regression
 * p = σ(a + b·score/100) fitted by Newton–Raphson; quality tracked with the Brier score.
 */
export const MIN_REPORTS = 300;
export const MIN_PER_CLASS = 50;

export interface Calibration { a: number; b: number; n: number; brier: number; fittedAt: string }

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fitLogistic(xs: number[], ys: number[]) {
  let a = 0, b = 0;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (let i = 0; i < xs.length; i++) {
      const p = sigmoid(a + b * xs[i]);
      const r = ys[i] - p, w = p * (1 - p);
      ga += r; gb += r * xs[i];
      haa += w; hab += w * xs[i]; hbb += w * xs[i] * xs[i];
    }
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-8) break;
  }
  const brier = xs.reduce((s, x, i) => s + (sigmoid(a + b * x) - ys[i]) ** 2, 0) / xs.length;
  return { a, b, brier };
}

export function refitCalibration(): { status: string; n: number; calibration?: Calibration } {
  const rows = db.prepare(`SELECT score_at_time AS s, caught AS y FROM catch_reports
    WHERE status = 'verified' AND score_at_time IS NOT NULL AND model_version = ?`).all(MODEL_VERSION) as { s: number; y: number }[];
  const n = rows.length;
  const pos = rows.filter((r) => r.y === 1).length;
  if (n < MIN_REPORTS || pos < MIN_PER_CLASS || n - pos < MIN_PER_CLASS) {
    db.prepare('UPDATE model_versions SET calibration = NULL WHERE id = ?').run(MODEL_VERSION);
    return { status: 'insufficient-data', n };
  }
  const { a, b, brier } = fitLogistic(rows.map((r) => r.s / 100), rows.map((r) => r.y));
  // Reject a calibration that doesn't beat the base-rate predictor.
  const base = pos / n;
  const brierBase = base * (1 - base);
  if (b <= 0 || brier >= brierBase) {
    db.prepare('UPDATE model_versions SET calibration = NULL WHERE id = ?').run(MODEL_VERSION);
    return { status: 'not-better-than-base-rate', n };
  }
  const cal: Calibration = { a, b, n, brier, fittedAt: nowIso() };
  db.prepare('UPDATE model_versions SET calibration = ? WHERE id = ?').run(JSON.stringify(cal), MODEL_VERSION);
  return { status: 'calibrated', n, calibration: cal };
}

export function currentCalibration(): Calibration | null {
  const row = db.prepare('SELECT calibration FROM model_versions WHERE id = ?').get(MODEL_VERSION) as { calibration: string | null } | undefined;
  return row?.calibration ? JSON.parse(row.calibration) : null;
}

export function probabilityFor(score: number, cal: Calibration | null): number | null {
  if (!cal) return null;
  return Math.round(sigmoid(cal.a + cal.b * (score / 100)) * 1000) / 10;
}

export function calibrationStatus() {
  const cal = currentCalibration();
  const verified = (db.prepare(`SELECT COUNT(*) AS n FROM catch_reports WHERE status='verified' AND model_version = ?`).get(MODEL_VERSION) as { n: number }).n;
  return {
    calibrated: !!cal,
    verifiedReports: verified,
    required: MIN_REPORTS,
    brier: cal?.brier ?? null,
    message: cal
      ? `Probability calibrated on ${cal.n} verified reports (Brier ${cal.brier.toFixed(3)}).`
      : `Not yet calibrated: ${verified} / ${MIN_REPORTS} verified catch reports. Scores are relative suitability, not probabilities.`,
  };
}
