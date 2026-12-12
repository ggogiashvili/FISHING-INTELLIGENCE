import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speciesFor, transliterate } from './osmLocations.ts';
import { SPECIES_BY_ID } from '../domain/species.ts';

test('Georgian names transliterate with English generic words', () => {
  assert.equal(transliterate('ფარავნის ტბა'), 'Paravnis Lake');
  assert.equal(transliterate('ჟინვალის წყალსაცავი'), 'Zhinvalis Reservoir');
  assert.equal(transliterate('მტკვარი'), 'Mtkvari');
  assert.equal(transliterate('ხრამი'), 'Khrami');
});

test('species rules follow water type, elevation and basin', () => {
  const mountainRiver = speciesFor('river', 1200, 'Mtskheta-Mtianeti', 0);
  assert.ok(mountainRiver.brown_trout > 0.5 && !mountainRiver.wels_catfish);
  const lowKura = speciesFor('river', 250, 'Kvemo Kartli', 0);
  assert.ok(lowKura.khramulya && lowKura.wels_catfish && lowKura.bream);
  const lowBlackSea = speciesFor('river', 50, 'Samegrelo-Zemo Svaneti', 0);
  assert.ok(!lowBlackSea.khramulya, 'khramulya is a Kura-basin fish');
  const javakheti = speciesFor('mountain_lake', 2000, 'Samtskhe-Javakheti', 5);
  assert.ok(javakheti.whitefish && javakheti.crucian_carp);
  const kakhetiReservoir = speciesFor('reservoir', 400, 'Kakheti', 3);
  assert.ok(kakhetiReservoir.silver_carp && kakhetiReservoir.zander && kakhetiReservoir.bream);
  for (const sp of [mountainRiver, lowKura, lowBlackSea, javakheti, kakhetiReservoir]) {
    for (const [id, a] of Object.entries(sp)) {
      assert.ok(SPECIES_BY_ID.has(id), `unknown species ${id}`);
      assert.ok(a > 0 && a <= 1);
    }
  }
});
