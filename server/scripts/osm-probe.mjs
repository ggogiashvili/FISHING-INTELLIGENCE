// Probe Overpass for what the OSM location import needs (read-only, prints counts).
// Uses a bounding box instead of area lookups (several public mirrors lack the area database).
const BBOX = '41.0,39.9,43.6,46.8'; // south,west,north,east around Georgia
const UA = 'FishingIntelligenceGeorgia/0.1 github.com/ggogiashvili/FISHING-INTELLIGENCE';
const URL = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const queries = {
  regions: `[out:json][timeout:180];relation["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"~"^GE-"](${BBOX});out tags geom;`,
  southOssetia: `[out:json][timeout:120];relation(1152717);out tags geom;`,
  water: `[out:json][timeout:180];(way["natural"="water"]["name"](${BBOX});relation["natural"="water"]["name"](${BBOX}););out bb tags;`,
  riversNearTowns: `[out:json][timeout:180];node["place"~"^(city|town)$"](${BBOX})->.t;way["waterway"="river"]["name"](around.t:1500);out tags geom;`,
};
for (const [name, q] of Object.entries(queries)) {
  const t0 = Date.now();
  try {
    const r = await fetch(URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(240000),
    });
    const text = await r.text();
    if (!(r.headers.get('content-type') ?? '').includes('json')) { console.log(name, r.status, text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160)); continue; }
    const els = JSON.parse(text).elements;
    console.log(`\n## ${name}: ${els.length} elements, ${(text.length / 1e6).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    if (name === 'regions' || name === 'southOssetia') els.forEach((e) => console.log(`  ${e.type}/${e.id} | ${e.tags['ISO3166-2'] ?? ''} | ${e.tags['name:en'] ?? e.tags.name} | members ${e.members?.length}`));
    if (name === 'water') {
      const kinds = {};
      for (const e of els) { const k = e.tags.water ?? '(none)'; kinds[k] = (kinds[k] ?? 0) + 1; }
      console.log('  water=* kinds:', JSON.stringify(kinds));
    }
    if (name === 'riversNearTowns') console.log('  rivers:', [...new Set(els.map((e) => e.tags['name:en'] ?? e.tags.name))].slice(0, 25).join(', '));
  } catch (e) { console.log(name, 'ERR', e.message); }
  await new Promise((r) => setTimeout(r, 3000));
}
