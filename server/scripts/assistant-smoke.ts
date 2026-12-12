// Smoke test: run every assistant tool against the local database (read-only).
// Usage: DISABLE_SCHEDULER=1 npx tsx scripts/assistant-smoke.ts
// Run every assistant tool against the real database (read-only), in both languages.
import Fastify from 'fastify';
import { routes } from '../src/api/routes.ts';
import { TOOLS, locationIdsIn } from '../src/assistant/tools.ts';
import { localParts } from '../src/engine/conditions.ts';

const app = Fastify();
await app.register(routes);
await app.ready();
const tomorrow = localParts(new Date(Date.now() + 86400_000).toISOString()).date;
const thisMonth = new Date().toISOString().slice(0, 7);
const tbilisi = { lat: 41.715, lon: 44.827 };
const cases: [string, unknown, 'en' | 'ka'][] = [
  ['find_best_locations', { start_date: tomorrow, start_hour: 5, end_hour: 10, limit: 3 }, 'en'],
  ['find_best_locations', { species_id: 'common_carp', limit: 3 }, 'ka'],
  ['find_best_locations', { near: tbilisi, max_km: 50, limit: 5 }, 'en'],
  ['find_best_locations', { max_km: 50 }, 'en'],
  ['get_location_details', { location_id: 'paravani' }, 'ka'],
  ['get_hourly_forecast', { location_id: 'tbilisi_sea', date: tomorrow, species_id: 'zander' }, 'en'],
  ['compare_locations', { location_ids: ['paravani', 'tabatskuri', 'tsalka'] }, 'ka'],
  ['get_species_guide', { species_id: 'brown_trout' }, 'ka'],
  ['get_history', { location_id: 'jandari', month: thisMonth }, 'en'],
  ['get_location_details', { location_id: 'atlantis' }, 'en'],
];
for (const [name, input, lang] of cases) {
  const tool = TOOLS.find((t) => t.name === name)!;
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) { console.log(`\n## ${name} ${JSON.stringify(input)} → rejected: ${parsed.error.issues.map((i) => i.message).join('; ')}`); continue; }
  const t0 = Date.now();
  const out = await tool.run(parsed.data as never, { app, lang, userLocation: null });
  const json = JSON.stringify(out);
  console.log(`\n## ${name} [${lang}] ${Date.now() - t0} ms, ${json.length} chars, locations: ${locationIdsIn(out).slice(0, 5).join(',')}`);
  console.log(json.slice(0, 600));
}
await app.close();
