import { test } from 'node:test';
import assert from 'node:assert/strict';
import { t, render, msg } from './i18n/messages.ts';
import { SPECIES } from './domain/species.ts';
import { SPECIES_KA, speciesTexts } from './domain/species.ka.ts';
import { hashPassword, verifyPassword } from './auth/auth.ts';
import { assembleRings, normName, simplify } from './pipeline/osm.ts';
import { waterTempFactor } from './engine/factors.ts';
import { db, nowIso } from './db/db.ts';
import { seed } from './pipeline/seed.ts';
import { evaluateAlerts } from './pipeline/alerts.ts';

test('alerts fire once for a qualifying forecast, in the user language, then respect cooldown', () => {
  seed();
  const uid = Number(db.prepare(`INSERT INTO users(email, display_name, password_hash, role, lang, created_at) VALUES ('a@example.test','A','x','user','ka',?)`).run(nowIso()).lastInsertRowid);
  db.prepare(`INSERT INTO alert_rules(user_id, location_id, species_id, min_score, created_at) VALUES (?, 'paravani', 'whitefish', 60, ?)`).run(uid, nowIso());
  const ts = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000 + 5 * 3600_000).toISOString();
  db.prepare(`INSERT INTO predictions(location_id, ts, computed_at, model_version, score, confidence, detail) VALUES ('paravani', ?, ?, 'test', 55, 0.7, ?)`)
    .run(ts, nowIso(), JSON.stringify({ s: { whitefish: 72, crucian_carp: 40 }, safety: [] }));
  assert.equal(evaluateAlerts().fired, 1);
  const n = db.prepare('SELECT title, body FROM notifications WHERE user_id = ?').get(uid) as { title: string; body: string };
  assert.match(n.title, /ფარავნის ტბა/);
  assert.match(n.body, /სიგი/);
  assert.equal(evaluateAlerts().fired, 0); // 12 h cooldown
});

test('every English message key has a Georgian translation', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('./i18n/messages.ts', import.meta.url), 'utf8'));
  const block = (name: string) => src.slice(src.indexOf(`const ${name}: Dict = {`), src.indexOf('\n};', src.indexOf(`const ${name}: Dict = {`)));
  const keys = (b: string) => new Set([...b.matchAll(/'([\w.]+)':/g)].map((m) => m[1]));
  const en = keys(block('en')), ka = keys(block('ka'));
  const missing = [...en].filter((k) => !ka.has(k));
  assert.deepEqual(missing, []);
});

test('every species has Georgian texts aligned with its tackle rules', () => {
  for (const s of SPECIES) {
    assert.ok(SPECIES_KA[s.id], `missing ka texts for ${s.id}`);
    assert.equal(speciesTexts(s, 'ka').tackle.length, s.tackle.length);
  }
});

test('messages render with params, species names and decimal commas', () => {
  const carp = SPECIES.find((s) => s.id === 'common_carp')!;
  const f = waterTempFactor(carp, 12.4);
  assert.match(render('en', f.note), /Common carp optimum: 18–26°C/);
  assert.match(render('ka', f.note), /კობრი: ოპტიმუმი 18–26°C/);
  assert.match(render('ka', f.note), /12,4°C/);
  assert.equal(t('ka', 'pressure.stable', { d: 1.5 }), 'წნევა სტაბილურია (+1,5 ჰპა/24 სთ)');
  assert.equal(render('en', 'legacy plain text'), 'legacy plain text');
  assert.equal(render('en', msg('nope.key')), 'nope.key');
});

test('password hashing round-trips and rejects wrong passwords', () => {
  const h = hashPassword('correct horse battery');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(verifyPassword('correct horse battery', h));
  assert.ok(!verifyPassword('wrong password', h));
  assert.notEqual(hashPassword('same'), hashPassword('same')); // salted
});

test('OSM ring assembly joins and closes segments', () => {
  const rings = assembleRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 1], [0, 0]]]);
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0][0], rings[0][rings[0].length - 1]);
  assert.equal(rings[0].length, 5);
});

test('Douglas-Peucker removes collinear points', () => {
  const line: [number, number][] = Array.from({ length: 50 }, (_, i) => [i, 0]);
  line.push([49, 10], [0, 10], [0, 0]);
  assert.ok(simplify(line, 0.01).length <= 6);
});

test('name normalization matches Georgian and English variants', () => {
  assert.equal(normName('ფარავნის ტბა'), normName('ფარავნის ტბა '));
  assert.equal(normName('Mtkvari (Kura)'), 'mtkvari');
  assert.equal(normName('Lake Paravani'), 'paravani');
  assert.equal(normName('მტკვარი (მცხეთა)'), 'მტკვარი');
});
