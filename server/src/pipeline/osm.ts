/**
 * OpenStreetMap import via the Overpass API (fair-use public service; run weekly, not per request).
 *
 *  1. Slipways and fishing spots → map POI layer; seeded locations near a slipway gain boat_launch.
 *  2. Protected areas → simplified polygons for the map.
 *  3. Named water bodies and rivers → verify (and, if clearly wrong, correct) seeded coordinates.
 *
 * Data © OpenStreetMap contributors, ODbL. Derived data keeps attribution in the UI.
 */
import { db, nowIso, tx } from '../db/db.ts';
import { config } from '../config.ts';
import { markSourceError, markSourceOk, registerSource } from '../providers/http.ts';
import { getLocations } from '../engine/run.ts';

registerSource({ id: 'osm-overpass', name: 'OpenStreetMap (Overpass API)', domain: 'geography', url: 'https://overpass-api.de', license: 'ODbL 1.0' });

const ENDPOINTS = [
  ...(process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : []),
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
/** south,west,north,east around Georgia; results are clipped to Georgia's regions afterwards. */
export const GE_BBOX = '41.0,39.9,43.6,46.8';
const GE = '';

export interface OsmEl {
  type: 'node' | 'way' | 'relation'; id: number; lat?: number; lon?: number;
  center?: { lat: number; lon: number }; tags?: Record<string, string>;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  geometry?: { lat: number; lon: number }[];
  members?: { type: string; ref: number; role: string; geometry?: { lat: number; lon: number }[] }[];
}

export async function overpass(query: string): Promise<OsmEl[]> {
  let lastErr: unknown;
  for (const url of ENDPOINTS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': config.userAgent },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(200_000),
        });
        if (res.status === 429 || res.status >= 500) throw new Error(`Overpass HTTP ${res.status}`);
        const text = await res.text();
        if (!res.ok) throw new Error(`Overpass HTTP ${res.status}: ${text.slice(0, 200)}`);
        // Overpass reports runtime errors (timeouts, load shedding) as an HTML page with status 200.
        if (!(res.headers.get('content-type') ?? '').includes('json')) {
          const reason = text.match(/<strong[^>]*>([\s\S]*?)<\/strong>([\s\S]*?)<\/p>/);
          throw new Error(`Overpass error page: ${reason ? (reason[1] + reason[2]).replace(/<[^>]+>/g, '').trim().slice(0, 200) : text.slice(0, 120)}`);
        }
        const json = JSON.parse(text) as { elements: OsmEl[]; remark?: string };
        if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error(`Overpass: ${json.remark.slice(0, 200)}`);
        return json.elements;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, [10_000, 30_000, 60_000][attempt]));
      }
    }
  }
  throw lastErr;
}

// ── Geometry helpers ─────────────────────────────────────────────────────────

type Pt = [number, number]; // [lon, lat]

function perpDist(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas–Peucker, iterative. */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i], pts[s], pts[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

/** Join way segments into closed rings by matching endpoints. */
export function assembleRings(segments: Pt[][]): Pt[][] {
  const segs = segments.filter((s) => s.length >= 2).map((s) => s.slice());
  const rings: Pt[][] = [];
  while (segs.length) {
    const ring = segs.shift()!;
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], end = ring[ring.length - 1];
        if (same(s[0], end)) ring.push(...s.slice(1));
        else if (same(s[s.length - 1], end)) ring.push(...s.slice(0, -1).reverse());
        else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    if (!same(ring[0], ring[ring.length - 1])) ring.push(ring[0]);
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

export function pointInRing(p: Pt, ring: Pt[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function areaGeometry(el: OsmEl, tol = 0.0015): GeoJSON.MultiPolygon | null {
  const toPts = (g: { lat: number; lon: number }[]) => g.map((p) => [p.lon, p.lat] as Pt);
  let outers: Pt[][] = [], inners: Pt[][] = [];
  if (el.type === 'way' && el.geometry) outers = assembleRings([toPts(el.geometry)]);
  else if (el.type === 'relation' && el.members) {
    outers = assembleRings(el.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => toPts(m.geometry!)));
    inners = assembleRings(el.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => toPts(m.geometry!)));
  }
  const simp = (r: Pt[]) => {
    const s = simplify(r, tol).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5] as Pt);
    return s.length >= 4 ? s : null;
  };
  const polys: Pt[][][] = [];
  for (const o of outers) {
    const so = simp(o);
    if (!so) continue;
    const holes = inners.filter((h) => pointInRing(h[0], o)).map(simp).filter((h): h is Pt[] => !!h);
    polys.push([so, ...holes]);
  }
  return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
}

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const centerOf = (el: OsmEl) =>
  el.lat != null ? { lat: el.lat, lon: el.lon! }
  : el.center ?? (el.bounds ? { lat: (el.bounds.minlat + el.bounds.maxlat) / 2, lon: (el.bounds.minlon + el.bounds.maxlon) / 2 } : null);

/** Distance (km) from a point to an element's bounding box; 0 when inside. */
function bboxDistKm(p: { lat: number; lon: number }, el: OsmEl): number {
  const b = el.bounds;
  if (!b) { const c = centerOf(el); return c ? km(p, c) : Infinity; }
  const q = { lat: Math.min(Math.max(p.lat, b.minlat), b.maxlat), lon: Math.min(Math.max(p.lon, b.minlon), b.maxlon) };
  return km(p, q);
}

// ── Georgia's regions (point-in-polygon) ────────────────────────────────────

const REGION_NAMES: Record<string, string | null> = {
  'GE-AJ': 'Adjara', 'GE-GU': 'Guria', 'GE-SJ': 'Samtskhe-Javakheti', 'GE-SZ': 'Samegrelo-Zemo Svaneti',
  'GE-TB': 'Tbilisi', 'GE-RL': 'Racha-Lechkhumi & Kvemo Svaneti', 'GE-IM': 'Imereti', 'GE-SK': 'Shida Kartli',
  'GE-MM': 'Mtskheta-Mtianeti', 'GE-KA': 'Kakheti', 'GE-KK': 'Kvemo Kartli',
  // Occupied territories: cannot be visited legally, so nothing there is imported.
  'GE-AB': null,
};
const SOUTH_OSSETIA_RELATION = 1152717;

export interface GeoFilter {
  /** Our region name for a point, or null when outside Georgia or inside an occupied territory. */
  regionAt(lat: number, lon: number): string | null;
}

export async function loadGeorgiaRegions(): Promise<GeoFilter> {
  const els = await overpass(`[out:json][timeout:180];(relation["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"~"^GE-"](${GE_BBOX});relation(${SOUTH_OSSETIA_RELATION}););out body geom;`);
  const shapes = els.map((el) => {
    const code = el.id === SOUTH_OSSETIA_RELATION ? 'OCCUPIED' : el.tags?.['ISO3166-2'] ?? '';
    const geom = areaGeometry(el, 0.0003);
    if (!geom) return null;
    const pts = geom.coordinates.flatMap((poly) => poly[0]);
    const bbox = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    return { code, region: code === 'OCCUPIED' ? null : REGION_NAMES[code] ?? null, polys: geom.coordinates as Pt[][][], bbox };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (shapes.filter((x) => x.code.startsWith('GE-') && x.code !== 'GE-AB').length < 11) throw new Error(`Region boundaries incomplete (${shapes.length} shapes)`);
  // Occupied territories first, so they win over the regions they overlap.
  shapes.sort((a, b) => Number(b.region === null) - Number(a.region === null));
  const inside = (p: Pt, polys: Pt[][][]) => polys.some(([outer, ...holes]) => pointInRing(p, outer) && !holes.some((h) => pointInRing(p, h)));
  return {
    regionAt(lat, lon) {
      const p: Pt = [lon, lat];
      for (const s of shapes) {
        if (lon < s.bbox[0] || lon > s.bbox[2] || lat < s.bbox[1] || lat > s.bbox[3]) continue;
        if (inside(p, s.polys)) return s.region;
      }
      return null;
    },
  };
}

// ── Name matching ────────────────────────────────────────────────────────────

const GENERIC = /\b(lake|reservoir|river|sea|the|at|near|lower|upper)\b|ტბა|წყალსაცავი|მდინარე|ზღვა/giu;
export function normName(s: string | undefined | null): string {
  return (s ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(GENERIC, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
const tokens = (s: string) => normName(s).split(' ').filter((x) => x.length >= 4);

// ── Import ───────────────────────────────────────────────────────────────────

export async function runOsmImport() {
  const started = Date.now();
  const t = nowIso();
  try {
    const geo = await loadGeorgiaRegions();
    const errors: string[] = [];
    const part = async (name: string, q: string) => { try { return await overpass(q); } catch (e) { errors.push(`${name}: ${(e as Error).message}`); return null; } };
    const poi = await part('poi', `[out:json][timeout:300];${GE}(nwr["leisure"="slipway"](${GE_BBOX});nwr["leisure"="fishing"](${GE_BBOX});nwr["fishing"~"^(yes|designated)$"](${GE_BBOX}););out center tags;`);
    const areas = await part('protected_areas', `[out:json][timeout:300];${GE}(relation["boundary"="protected_area"](${GE_BBOX});way["boundary"="protected_area"](${GE_BBOX});relation["leisure"="nature_reserve"](${GE_BBOX});way["leisure"="nature_reserve"](${GE_BBOX}););out geom;`);
    const water = await part('water', `[out:json][timeout:300];${GE}(way["natural"="water"]["name"](${GE_BBOX});relation["natural"="water"]["name"](${GE_BBOX});way["waterway"="river"]["name"](${GE_BBOX}););out bb tags;`);
    if (errors.length < 3) markSourceOk('osm-overpass');

    let slipways = 0, spots = 0, protectedAreas = 0;
    const up = db.prepare(`INSERT INTO osm_features(id, kind, name, name_en, lat, lon, tags, geometry, imported_at) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, name=excluded.name, name_en=excluded.name_en, lat=excluded.lat, lon=excluded.lon,
      tags=excluded.tags, geometry=excluded.geometry, imported_at=excluded.imported_at`);
    tx(() => {
      for (const el of poi ?? []) {
        const c = centerOf(el);
        if (!c || !geo.regionAt(c.lat, c.lon)) continue;
        const kind = el.tags?.leisure === 'slipway' ? 'slipway' : 'fishing_spot';
        kind === 'slipway' ? slipways++ : spots++;
        up.run(`${el.type}/${el.id}`, kind, el.tags?.name ?? null, el.tags?.['name:en'] ?? null, c.lat, c.lon, JSON.stringify(el.tags ?? {}), null, t);
      }
      for (const el of areas ?? []) {
        const geom = areaGeometry(el);
        if (!geom) continue;
        const ring = geom.coordinates[0][0];
        const lon = ring.reduce((a, p) => a + p[0], 0) / ring.length, lat = ring.reduce((a, p) => a + p[1], 0) / ring.length;
        if (!geo.regionAt(lat, lon)) continue;
        protectedAreas++;
        up.run(`${el.type}/${el.id}`, 'protected_area', el.tags?.name ?? null, el.tags?.['name:en'] ?? null, lat, lon, JSON.stringify(el.tags ?? {}), JSON.stringify(geom), t);
      }
      // Drop features that disappeared from OSM — only for the parts that were fetched successfully.
      if (poi) db.prepare("DELETE FROM osm_features WHERE kind IN ('slipway','fishing_spot') AND imported_at < ?").run(t);
      if (areas) db.prepare("DELETE FROM osm_features WHERE kind = 'protected_area' AND imported_at < ?").run(t);
    });

    // ── Verify seeded locations against OSM ──
    const locs = getLocations();
    const slipPts = (poi ?? []).filter((e) => e.tags?.leisure === 'slipway').map(centerOf).filter(Boolean) as { lat: number; lon: number }[];
    const results: { id: string; status: string; distanceKm?: number; osm?: string }[] = [];
    const upLoc = db.prepare('UPDATE locations SET coord_verified = 1, osm_id = ?, coord_note = ?, updated_at = ? WHERE id = ?');
    const flagLoc = db.prepare('UPDATE locations SET coord_verified = 0, osm_id = ?, coord_note = ?, updated_at = ? WHERE id = ?');
    const markBoat = db.prepare('UPDATE locations SET boat_launch = 1 WHERE id = ?');
    tx(() => {
      for (const l of locs) {
        if (slipPts.some((p) => km(p, l) <= 2)) markBoat.run(l.id);
        const isRiver = l.water_type === 'river';
        const ourKa = normName(l.name_ka);
        const ourTokens = new Set([...tokens(l.name), ...tokens(l.water_body ?? '')]);
        const candidates = (water ?? []).filter((e) => {
          const isRiverEl = e.tags?.waterway === 'river';
          if (isRiver !== isRiverEl) return false;
          if (bboxDistKm(l, e) > (isRiver ? 3 : 12)) return false;
          const osmKa = normName(e.tags?.['name:ka'] ?? e.tags?.name);
          if (ourKa && osmKa && (ourKa === osmKa || ourKa.split(' ')[0] === osmKa.split(' ')[0])) return true;
          const osmEn = new Set([...tokens(e.tags?.['name:en'] ?? ''), ...tokens(e.tags?.['name:ru'] ?? '')]);
          return [...ourTokens].some((x) => osmEn.has(x));
        }).map((e) => ({ e, d: bboxDistKm(l, e) })).sort((a, b) => a.d - b.d);

        const best = candidates[0];
        if (!water) continue;
        if (!best) { results.push({ id: l.id, status: 'no-match' }); continue; }
        const osmId = `${best.e.type}/${best.e.id}`;
        const name = best.e.tags?.['name:en'] ?? best.e.tags?.name ?? osmId;
        if (best.d <= (isRiver ? 1.5 : 1)) {
          upLoc.run(osmId, `Inside the extent of OSM ${osmId} (${name})`, t, l.id);
          results.push({ id: l.id, status: 'verified', osm: osmId });
        } else {
          // Never move a location automatically: bounding-box centres can fall on land or across a border.
          flagLoc.run(osmId, `Needs review: nearest matching OSM water body ${name} (${osmId}) is ${best.d.toFixed(1)} km away`, t, l.id);
          results.push({ id: l.id, status: 'review', distanceKm: Math.round(best.d * 10) / 10, osm: osmId });
        }
      }
    });
    const summary = {
      slipways, fishingSpots: spots, protectedAreas,
      verified: results.filter((r) => r.status === 'verified').length,
      needsReview: results.filter((r) => r.status === 'review'),
      unmatched: results.filter((r) => r.status === 'no-match').map((r) => r.id),
      seconds: Math.round((Date.now() - started) / 1000),
      errors,
    };
    if (errors.length) {
      markSourceError('osm-overpass', new Error(errors.join(' | ')));
      throw new Error(`Partial OSM import (saved what succeeded): ${JSON.stringify(summary)}`);
    }
    return summary;
  } catch (e) {
    markSourceError('osm-overpass', e);
    throw e;
  }
}
