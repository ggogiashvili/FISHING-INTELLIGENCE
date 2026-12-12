/**
 * Maintenance commands, run alongside (or instead of) the server:
 *   npm run cli -- osm-import      Import OSM features and verify location coordinates
 *   npm run cli -- pipeline        Run one data pipeline pass
 *   npm run cli -- make-admin <email>   Grant the admin role to an existing account
 */
import { db, nowIso } from './db/db.ts';
import { seed } from './pipeline/seed.ts';
import { runOsmImport } from './pipeline/osm.ts';
import { runPipeline } from './pipeline/jobs.ts';

const [cmd, arg] = process.argv.slice(2);
seed();

async function recorded<T>(job: string, fn: () => Promise<T>) {
  const id = Number(db.prepare(`INSERT INTO job_runs(job, started_at, status) VALUES (?, ?, 'running')`).run(job, nowIso()).lastInsertRowid);
  try {
    const r = await fn();
    db.prepare(`UPDATE job_runs SET finished_at=?, status='ok', detail=? WHERE id=?`).run(nowIso(), JSON.stringify(r), id);
    return r;
  } catch (e) {
    db.prepare(`UPDATE job_runs SET finished_at=?, status='error', detail=? WHERE id=?`).run(nowIso(), (e as Error).message, id);
    throw e;
  }
}

try {
  if (cmd === 'osm-import') console.log(JSON.stringify(await recorded('osm_import', runOsmImport), null, 2));
  else if (cmd === 'pipeline') console.log(JSON.stringify(await runPipeline(), null, 2));
  else if (cmd === 'make-admin' && arg) {
    const r = db.prepare(`UPDATE users SET role = 'admin' WHERE email = ?`).run(arg.toLowerCase());
    console.log(r.changes ? `${arg} is now an admin` : `No account with email ${arg}`);
  } else {
    console.log('Usage: npm run cli -- osm-import | pipeline | make-admin <email>');
    process.exitCode = 1;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
process.exit();
