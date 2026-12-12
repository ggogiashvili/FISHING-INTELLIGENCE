import { db, nowIso } from '../db/db.ts';
import { asLang, spName, t } from '../i18n/messages.ts';
import { scoreLabel } from '../engine/score.ts';
import { localParts } from '../engine/conditions.ts';

const COOLDOWN_H = 12;
const HORIZON_H = 48;

/**
 * Evaluate users' alert rules against the latest predictions. A rule fires when the location
 * (or the chosen species) reaches its threshold within the next 48 h, at most once per 12 h.
 */
export function evaluateAlerts() {
  const now = Date.now();
  const from = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString();
  const to = new Date(now + HORIZON_H * 3600_000).toISOString();
  const rules = db.prepare(`SELECT a.*, u.lang, l.name, l.name_ka FROM alert_rules a JOIN users u ON u.id = a.user_id
    JOIN locations l ON l.id = a.location_id WHERE a.active = 1`).all() as any[];
  const preds = db.prepare('SELECT ts, score, detail FROM predictions WHERE location_id = ? AND ts >= ? AND ts <= ? ORDER BY ts');
  const insert = db.prepare('INSERT INTO notifications(user_id, kind, title, body, location_id, target_ts, created_at) VALUES (?,?,?,?,?,?,?)');
  const fired = db.prepare('UPDATE alert_rules SET last_fired_at = ? WHERE id = ?');
  let count = 0;
  for (const r of rules) {
    if (r.last_fired_at && now - Date.parse(r.last_fired_at) < COOLDOWN_H * 3600_000) continue;
    let best: { ts: string; score: number; sp: string | null } | null = null;
    for (const p of preds.all(r.location_id, from, to) as any[]) {
      const d = JSON.parse(p.detail);
      const score = r.species_id ? d.s[r.species_id] ?? 0 : p.score;
      const topSp = r.species_id ?? Object.entries(d.s as Record<string, number>).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      if (score >= r.min_score && (!best || score > best.score)) best = { ts: p.ts, score, sp: topSp };
    }
    if (!best) continue;
    const lang = asLang(r.lang);
    const lp = localParts(best.ts);
    const when = `${lp.date} ${String(lp.hour).padStart(2, '0')}:00`;
    insert.run(r.user_id, 'alert',
      t(lang, 'alert.title', { name: lang === 'ka' ? r.name_ka : r.name, label: scoreLabel(best.score, lang), score: Math.round(best.score) }),
      t(lang, 'alert.body', { when, sp: best.sp ? spName(lang, best.sp) : '' }),
      r.location_id, best.ts, nowIso());
    fired.run(nowIso(), r.id);
    count++;
  }
  return { rules: rules.length, fired: count };
}
