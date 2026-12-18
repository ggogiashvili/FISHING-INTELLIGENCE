import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Load private settings (API keys) from server/.env if present. Git ignores this file, and the
// values apply only to this server process. Variables already set in the shell take precedence.
const envFile = join(root, '.env');
if (existsSync(envFile) && !process.env.NODE_TEST_CONTEXT) {
  const before = { ...process.env };
  process.loadEnvFile(envFile);
  for (const [k, v] of Object.entries(before)) if (v !== undefined) process.env[k] = v;
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  dbPath: process.env.DB_PATH ?? (process.env.NODE_TEST_CONTEXT ? ':memory:' : join(root, 'data', 'fishing.db')),
  webDist: join(root, '..', 'web', 'dist'),
  /** Pipeline cadence (minutes). */
  pipelineIntervalMin: Number(process.env.PIPELINE_INTERVAL_MIN ?? 15),
  /** Don't re-download weather more often than the provider updates. */
  /**
   * Open-Meteo's free tier allows ~10k weighted calls/day; a 46-day request counts ~3.3×.
   * 120 min keeps ~120 locations at ~4.6k/day. Models update every 1–6 h, scores still recompute every 15 min.
   */
  weatherRefreshMin: 120,
  hydroRefreshMin: 360,
  forecastDays: 16,
  /** Past days of analysis weather: 14 for water-model warm-up + 16 that close the gap to the ERA5 hindcast. */
  pastDays: 30,
  /** MET Norway requires an identifying User-Agent. Set FI_CONTACT to a URL or address you control. */
  userAgent: `FishingIntelligenceGeorgia/0.1 ${process.env.FI_CONTACT ?? 'github.com/ggogiashvili/FISHING-INTELLIGENCE'}`,
  disableScheduler: process.env.DISABLE_SCHEDULER === '1',
};
