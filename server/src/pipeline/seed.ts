import { db, nowIso, tx } from '../db/db.ts';
import { SAFETY_KA, SEED_LOCATIONS } from '../domain/locations.seed.ts';
import { SPECIES_BY_ID } from '../domain/species.ts';
import { MODEL_VERSION } from '../engine/score.ts';

export function seed() {
  const t = nowIso();
  tx(() => {
    const upLoc = db.prepare(`INSERT INTO locations(id, name, name_ka, water_type, water_body, region, lat, lon, elevation_m,
      access, facilities, boat_launch, popularity, safety, coord_verified, source, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, name_ka=excluded.name_ka, water_type=excluded.water_type,
        water_body=excluded.water_body, region=excluded.region, lat=excluded.lat, lon=excluded.lon,
        elevation_m=excluded.elevation_m, access=excluded.access, facilities=excluded.facilities,
        boat_launch=excluded.boat_launch, popularity=excluded.popularity, safety=excluded.safety, updated_at=excluded.updated_at
      WHERE locations.coord_verified = 0`);
    const upSp = db.prepare(`INSERT INTO location_species(location_id, species_id, abundance, evidence) VALUES (?,?,?,?)
      ON CONFLICT(location_id, species_id) DO UPDATE SET abundance=excluded.abundance, evidence=excluded.evidence
      WHERE location_species.evidence IN ('assumed','literature')`);
    for (const l of SEED_LOCATIONS) {
      upLoc.run(l.id, l.name, l.nameKa, l.type, l.body, l.region, l.lat, l.lon, l.elev, JSON.stringify(l.access),
        JSON.stringify(l.facilities), l.boat ? 1 : 0, l.popularity, l.safety ?? null,
        'seed:manual — approximate coordinates, pending OSM verification', t);
      for (const [sid, [ab, ev]] of Object.entries(l.species)) {
        if (!SPECIES_BY_ID.has(sid)) throw new Error(`Unknown species ${sid} at ${l.id}`);
        upSp.run(l.id, sid, ab, ev);
      }
    }
    const upKa = db.prepare('UPDATE locations SET safety_ka = ? WHERE id = ?');
    for (const [id, text] of Object.entries(SAFETY_KA)) upKa.run(text, id);
    db.prepare(`INSERT OR IGNORE INTO model_versions(id, created_at, description) VALUES (?,?,?)`)
      .run(MODEL_VERSION, t, 'Knowledge-based weighted geometric model; species-specific factor parameters; uncalibrated.');
  });
}
