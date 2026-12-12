/**
 * Generate fishing locations from OpenStreetMap (ODbL).
 *
 *  - Lakes and reservoirs: named OSM water polygons above a minimum area. The location point is
 *    the shoreline vertex nearest the polygon's centre, so it is always on the water's edge
 *    (never on land in the middle of a bounding box, never across a border).
 *  - River spots: where a named river passes within 1.5 km of a city or town, on the river line,
 *    at least 12 km apart along the same river.
 *  - Only points inside Georgia's regions, outside the occupied territories.
 *  - Elevation from the Open-Meteo elevation API.
 *  - Species from basin (Black Sea / Kura), water type and elevation — always marked "assumed"
 *    until verified catch reports confirm them.
 */
import { db, nowIso, tx } from '../db/db.ts';
import { getJson } from '../providers/http.ts';
import { getLocations } from '../engine/run.ts';
import type { WaterType } from '../domain/species.ts';
import { GE_BBOX, centerOf, km, loadGeorgiaRegions, overpass, type GeoFilter, type OsmEl } from './osm.ts';

type Pt = { lat: number; lon: number };

// ── Transliteration (Georgian national system, simplified without apostrophes) ──

const KA2LAT: Record<string, string> = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o',
  პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts',
  ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h',
};
export function transliterate(ka: string): string {
  const generic: [RegExp, string][] = [[/\s*ტბა$/u, ' Lake'], [/\s*წყალსაცავი$/u, ' Reservoir'], [/\s*ტბორი$/u, ' Pond']];
  let suffix = '';
  let s = ka.trim();
  for (const [re, en] of generic) if (re.test(s)) { s = s.replace(re, ''); suffix = en; break; }
  const lat = [...s].map((ch) => KA2LAT[ch] ?? ch).join('');
  return (lat.charAt(0).toUpperCase() + lat.slice(1) + suffix).trim();
}
const hasGeorgian = (s: string) => /[ა-ჿ]/.test(s);

// ── Species rules ────────────────────────────────────────────────────────────

const BLACK_SEA_REGIONS = new Set(['Adjara', 'Guria', 'Samegrelo-Zemo Svaneti', 'Imereti', 'Racha-Lechkhumi & Kvemo Svaneti']);

export function speciesFor(type: WaterType, elev: number, region: string, areaKm2: number): Record<string, number> {
  const kura = !BLACK_SEA_REGIONS.has(region);
  const sp: Record<string, number> = {};
  const add = (id: string, a: number, cond = true) => { if (cond) sp[id] = a; };
  if (type === 'river') {
    if (elev >= 900) { add('brown_trout', 0.55); add('chub', 0.15, elev < 1300); }
    else if (elev >= 500) { add('brown_trout', 0.35); add('chub', 0.45); add('barbel', 0.35); add('khramulya', 0.45, kura); }
    else if (kura) {
      add('barbel', 0.5); add('chub', 0.5); add('common_carp', 0.25); add('wels_catfish', 0.3);
      add('khramulya', 0.5); add('bream', 0.2, elev < 300);
    } else {
      add('barbel', 0.45); add('chub', 0.5); add('brown_trout', 0.2, elev >= 150);
      add('common_carp', 0.2, elev < 50); add('pike', 0.15, elev < 50); add('wels_catfish', 0.15, elev < 50);
    }
  } else if (type === 'pond') {
    add('crucian_carp', 0.6); add('common_carp', 0.5); add('grass_carp', 0.2);
  } else if (type === 'mountain_lake') {
    if (elev >= 2400) return {};
    add('crucian_carp', 0.45); add('common_carp', 0.3, elev < 2150); add('brown_trout', 0.3, elev < 2400);
    add('whitefish', 0.3, (region === 'Samtskhe-Javakheti' || region === 'Kvemo Kartli') && elev >= 1450 && elev <= 2200);
  } else if (elev >= 1000) {
    add('common_carp', 0.4); add('crucian_carp', 0.5); add('brown_trout', 0.2); add('khramulya', 0.25, kura && type === 'reservoir'); add('perch', 0.2);
  } else {
    add('common_carp', 0.5); add('crucian_carp', 0.6); add('perch', 0.3);
    if (kura && elev < 700) {
      add('wels_catfish', 0.25); add('zander', 0.25); add('bream', 0.3, areaKm2 > 1);
      add('silver_carp', 0.3, type === 'reservoir'); add('grass_carp', 0.25, type === 'reservoir');
    }
    if (!kura) { add('pike', 0.25, elev < 300); add('chub', 0.25, type === 'reservoir'); add('barbel', 0.2, type === 'reservoir'); }
  }
  return sp;
}

// ── Geometry helpers ─────────────────────────────────────────────────────────

const EXCLUDED_WATER = new Set(['river', 'canal', 'stream', 'ditch', 'drain', 'wastewater', 'basin', 'lock', 'fishpass', 'moat',
  'fountain', 'reflecting_pool', 'swimming_pool', 'salt_pool', 'cooling', 'evaporation']);

/** Dried lakes, marshes and river arms are not fishing waters. */
const JUNK_NAME = /dried|drained|swamp|marsh|დამშრალი|ჭაობი|შტო\b|შტო$/iu;

function bboxKm2(b: NonNullable<OsmEl['bounds']>) {
  return (b.maxlat - b.minlat) * 111 * (b.maxlon - b.minlon) * 111 * Math.cos(((b.minlat + b.maxlat) / 2) * Math.PI / 180);
}

/** Outer-ring vertices of a way/relation returned with `out geom`. */
function outerVertices(el: OsmEl): Pt[] {
  if (el.type === 'way') return el.geometry ?? [];
  return (el.members ?? []).filter((m) => m.role !== 'inner').flatMap((m) => m.geometry ?? []);
}

/** Polygon area (km²) of the largest outer ring, via the shoelace formula on a local projection. */
function polygonKm2(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  const lat0 = pts[0].lat * Math.PI / 180;
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].lon * 111 * Math.cos(lat0), yi = pts[i].lat * 111;
    const xj = pts[j].lon * 111 * Math.cos(lat0), yj = pts[j].lat * 111;
    a += xj * yi - xi * yj;
  }
  return Math.abs(a / 2);
}

function nearestOnSegment(p: Pt, a: Pt, b: Pt): Pt {
  const dx = b.lon - a.lon, dy = b.lat - a.lat;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.lon - a.lon) * dx + (p.lat - a.lat) * dy) / len)) : 0;
  return { lat: a.lat + t * dy, lon: a.lon + t * dx };
}

// ── Candidates ───────────────────────────────────────────────────────────────

export interface Candidate {
  id: string; osmId: string; name: string; nameKa: string; type: WaterType; body: string; region: string;
  lat: number; lon: number; elev: number; areaKm2: number | null; species: Record<string, number>; note: string;
}

async function lakeCandidates(geo: GeoFilter, minKm2: number) {
  // The bbox is split into tiles: one big query times out on busy public servers.
  const [s, w, n, e] = GE_BBOX.split(',').map(Number);
  const tiles: string[] = [];
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
    const ts = s + ((n - s) * i) / 2, tn = s + ((n - s) * (i + 1)) / 2, tw = w + ((e - w) * j) / 3, te = w + ((e - w) * (j + 1)) / 3;
    tiles.push(`${ts.toFixed(3)},${tw.toFixed(3)},${tn.toFixed(3)},${te.toFixed(3)}`);
  }
  const seen = new Map<string, OsmEl>();
  for (const t of tiles) {
    const els = await overpass(`[out:json][timeout:180];(way["natural"="water"]["name"](${t});relation["natural"="water"]["name"](${t}););out bb tags;`);
    for (const el of els) seen.set(`${el.type}/${el.id}`, el);
  }
  const pre = [...seen.values()].filter((el) => {
    const water = el.tags?.water;
    if (water && EXCLUDED_WATER.has(water)) return false;
    if (el.tags?.leisure === 'swimming_pool' || el.tags?.amenity === 'fountain') return false;
    if (el.tags?.intermittent === 'yes' || el.tags?.seasonal === 'yes' || el.tags?.wetland) return false;
    if (JUNK_NAME.test(`${el.tags?.name ?? ''} ${el.tags?.['name:en'] ?? ''}`)) return false;
    if (!el.bounds || bboxKm2(el.bounds) < minKm2) return false;
    const c = centerOf(el);
    return !!c && !!geo.regionAt(c.lat, c.lon);
  });
  // Full geometry only for the pre-filtered set, in chunks.
  const geomById = new Map<string, OsmEl>();
  for (let i = 0; i < pre.length; i += 60) {
    const chunk = pre.slice(i, i + 60);
    const ways = chunk.filter((x) => x.type === 'way').map((x) => x.id);
    const rels = chunk.filter((x) => x.type === 'relation').map((x) => x.id);
    const q = `[out:json][timeout:180];(${ways.length ? `way(id:${ways.join(',')});` : ''}${rels.length ? `relation(id:${rels.join(',')});` : ''});out body geom;`;
    for (const el of await overpass(q)) geomById.set(`${el.type}/${el.id}`, el);
  }
  const out: Omit<Candidate, 'elev' | 'species' | 'type' | 'id'>[] = [];
  const kinds = new Map<string, string>();
  for (const el of pre) {
    const g = geomById.get(`${el.type}/${el.id}`);
    const verts = g ? outerVertices(g) : [];
    if (verts.length < 3) continue;
    const area = polygonKm2(el.type === 'way' ? verts : verts); // relations: approximate over joined outers
    if (area < minKm2 * 0.4) continue; // bbox overestimates; require a real polygon of reasonable size
    const c = centerOf(el)!;
    const shore = verts.reduce((best, v) => (km(v, c) < km(best, c) ? v : best), verts[0]);
    const region = geo.regionAt(shore.lat, shore.lon);
    if (!region) continue;
    const ka = el.tags!['name:ka'] ?? el.tags!.name;
    const en = el.tags!['name:en'] ?? (hasGeorgian(ka) ? transliterate(ka) : ka);
    const osmId = `${el.type}/${el.id}`;
    kinds.set(osmId, el.tags?.water === 'reservoir' || el.tags?.landuse === 'reservoir' ? 'reservoir' : el.tags?.water === 'pond' ? 'pond' : 'lake');
    out.push({ osmId, name: en, nameKa: hasGeorgian(ka) ? ka : ka, body: en, region, lat: shore.lat, lon: shore.lon, areaKm2: Math.round(area * 100) / 100,
      note: `Shore point of OSM ${osmId} (${Math.round(area * 100) / 100} km²)` });
  }
  return { list: out, kinds };
}

async function riverCandidates(geo: GeoFilter) {
  const towns = await overpass(`[out:json][timeout:120];node["place"~"^(city|town)$"](${GE_BBOX});out body;`);
  const rivers = await overpass(`[out:json][timeout:180];node["place"~"^(city|town)$"](${GE_BBOX})->.t;way["waterway"="river"]["name"](around.t:1500);out tags geom;`);
  const out: Omit<Candidate, 'elev' | 'species' | 'type' | 'id'>[] = [];
  const perRiver = new Map<string, Pt[]>();
  // Bigger towns first so they win the 12 km spacing.
  const ordered = towns.filter((t) => t.lat != null && geo.regionAt(t.lat, t.lon!))
    .sort((a, b) => Number(b.tags?.population ?? 0) - Number(a.tags?.population ?? 0));
  for (const town of ordered) {
    const tp = { lat: town.lat!, lon: town.lon! };
    let best: { p: Pt; d: number; river: OsmEl } | null = null;
    for (const r of rivers) {
      const g = r.geometry ?? [];
      for (let i = 1; i < g.length; i++) {
        const p = nearestOnSegment(tp, g[i - 1], g[i]);
        const d = km(tp, p);
        if (d <= 1.5 && (!best || d < best.d)) best = { p, d, river: r };
      }
    }
    if (!best) continue;
    const region = geo.regionAt(best.p.lat, best.p.lon);
    if (!region) continue;
    const rKa = best.river.tags!['name:ka'] ?? best.river.tags!.name;
    const rEn = best.river.tags!['name:en'] ?? (hasGeorgian(rKa) ? transliterate(rKa) : rKa);
    if (!hasGeorgian(rKa) && !best.river.tags!['name:ka']) continue; // foreign rivers just over the border
    if (/ხევი|khevi/iu.test(`${rKa} ${best.river.tags!['name:en'] ?? ''}`)) continue; // ravine creeks, too small
    const key = rEn.toLowerCase();
    const prev = perRiver.get(key) ?? [];
    if (prev.some((q) => km(q, best!.p) < 12)) continue;
    prev.push(best.p); perRiver.set(key, prev);
    const tKa = town.tags!['name:ka'] ?? town.tags!.name;
    const tEn = town.tags!['name:en'] ?? (hasGeorgian(tKa) ? transliterate(tKa) : tKa);
    out.push({ osmId: `way/${best.river.id}`, name: `${rEn} at ${tEn}`, nameKa: `${rKa} (${tKa})`, body: rEn, region,
      lat: Math.round(best.p.lat * 1e5) / 1e5, lon: Math.round(best.p.lon * 1e5) / 1e5, areaKm2: null,
      note: `On OSM river way/${best.river.id}, ${best.d.toFixed(1)} km from ${tEn} (node/${town.id})` });
  }
  return out;
}

async function elevations(points: Pt[]): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const chunk = points.slice(i, i + 100);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${chunk.map((p) => p.lat.toFixed(4)).join(',')}&longitude=${chunk.map((p) => p.lon.toFixed(4)).join(',')}`;
    const r = await getJson<{ elevation: number[] }>(url, { maxAgeMin: 30 * 24 * 60 });
    out.push(...r.data.elevation);
  }
  return out;
}

// ── Import ───────────────────────────────────────────────────────────────────

export async function runOsmLocationImport(opts: { dryRun?: boolean; minKm2?: number } = {}) {
  const minKm2 = opts.minKm2 ?? 0.25;
  const geo = await loadGeorgiaRegions();
  const lakes = await lakeCandidates(geo, minKm2);
  const rivers = await riverCandidates(geo);

  const existing = getLocations();
  const existingOsm = new Set(existing.map((l) => l.osm_id).filter(Boolean));
  const raw = [...lakes.list.map((c) => ({ ...c, kind: lakes.kinds.get(c.osmId)! })), ...rivers.map((c) => ({ ...c, kind: 'river' }))];
  // Skip anything already covered (same OSM object for lakes, or within 3 km of an existing location).
  const fresh = raw.filter((c) => !(c.kind !== 'river' && existingOsm.has(c.osmId)) && !existing.some((l) => km(l, c) < 3));
  // And de-duplicate among themselves (e.g. a reservoir and a town spot on the same shore).
  const unique: typeof fresh = [];
  for (const c of fresh) if (!unique.some((u) => km(u, c) < 2)) unique.push(c);

  const elev = await elevations(unique);
  const candidates: Candidate[] = unique.map((c, i) => {
    const e = Math.round(elev[i] ?? 0);
    const type: WaterType = c.kind === 'river' ? 'river' : c.kind === 'pond' ? 'pond' : e >= 1500 && c.kind === 'lake' ? 'mountain_lake' : (c.kind as WaterType);
    const id = c.kind === 'river' ? `osm_river_${c.osmId.split('/')[1]}_${Math.round(c.lat * 1000)}` : `osm_${c.osmId.replace('/', '_')}`;
    return { ...c, id, type, elev: e, species: speciesFor(type, e, c.region, c.areaKm2 ?? 0) };
  }).filter((c) => Object.keys(c.species).length > 0);

  const summary = {
    lakesAndReservoirs: candidates.filter((c) => c.type !== 'river').length,
    riverSpots: candidates.filter((c) => c.type === 'river').length,
    byRegion: Object.fromEntries([...new Set(candidates.map((c) => c.region))].sort().map((r) => [r, candidates.filter((c) => c.region === r).length])),
    skippedExisting: raw.length - fresh.length,
    dryRun: !!opts.dryRun,
  };
  if (opts.dryRun) return { summary, candidates };

  const t = nowIso();
  const slipways = (db.prepare(`SELECT lat, lon FROM osm_features WHERE kind = 'slipway'`).all() as any[]);
  const upLoc = db.prepare(`INSERT INTO locations(id, name, name_ka, water_type, water_body, region, lat, lon, elevation_m, access, facilities,
      boat_launch, popularity, safety, coord_verified, source, updated_at, osm_id, coord_note, origin)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,1,?,?,?,?,'osm')
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, name_ka=excluded.name_ka, water_type=excluded.water_type, region=excluded.region,
      lat=excluded.lat, lon=excluded.lon, elevation_m=excluded.elevation_m, updated_at=excluded.updated_at, coord_note=excluded.coord_note
    WHERE locations.origin = 'osm'`);
  const upSp = db.prepare(`INSERT INTO location_species(location_id, species_id, abundance, evidence) VALUES (?,?,?,'assumed')
    ON CONFLICT(location_id, species_id) DO NOTHING`);
  tx(() => {
    for (const c of candidates) {
      const boat = slipways.some((s) => km(s, c) <= 2) ? 1 : 0;
      const popularity = c.areaKm2 && c.areaKm2 > 5 ? 0.45 : 0.3;
      upLoc.run(c.id, c.name, c.nameKa, c.type, c.body, c.region, c.lat, c.lon, c.elev,
        JSON.stringify({ road: 'unknown', parking: false, walkMin: 0, difficulty: 'moderate' }), '[]', boat, popularity,
        `OpenStreetMap ${c.osmId} (ODbL) — generated; species assumed from basin, water type and elevation`, t, c.osmId, c.note);
      for (const [sid, ab] of Object.entries(c.species)) upSp.run(c.id, sid, ab);
    }
  });
  return { summary: { ...summary, imported: candidates.length }, candidates: candidates.map((c) => ({ id: c.id, name: c.name, type: c.type, region: c.region })) };
}
