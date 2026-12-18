import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.ts';

const here = dirname(fileURLToPath(import.meta.url));

mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));

// Additive column migrations for databases created by earlier versions.
const MIGRATIONS: [table: string, column: string, ddl: string][] = [
  ['locations', 'safety_ka', 'TEXT'],
  ['locations', 'osm_id', 'TEXT'],
  ['locations', 'coord_note', 'TEXT'],
  ['locations', 'origin', "TEXT NOT NULL DEFAULT 'seed'"],
  ['assistant_usage', 'first_token_ms', 'INTEGER'],
  ['assistant_usage', 'duration_ms', 'INTEGER'],
  ['catch_reports', 'user_id', 'INTEGER'],
  ['catch_reports', 'moderated_by', 'INTEGER'],
  ['catch_reports', 'moderated_at', 'TEXT'],
  ['catch_reports', 'moderation_note', 'TEXT'],
];
for (const [table, column, ddl] of MIGRATIONS) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const nowIso = () => new Date().toISOString();
