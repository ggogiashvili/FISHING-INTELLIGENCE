import type { FastifyInstance } from 'fastify';
import { db, nowIso } from '../db/db.ts';
import { SPECIES, SPECIES_BY_ID } from '../domain/species.ts';
import { localParts } from '../engine/conditions.ts';
import { computeLocation, getLocation, getLocations, getLocationSpecies, type LocationRow } from '../engine/run.ts';
import { MODEL_VERSION, bestWindows, confidenceLabel, explain, pickTackle, scoreLabel } from '../engine/score.ts';
import { calibrationStatus, currentCalibration, probabilityFor } from '../engine/calibration.ts';
import { recommendForDay } from '../engine/recommend.ts';
import { moonPhaseName, sunTimes } from '../providers/astronomy.ts';
import { addClient, clientCount } from '../realtime/sse.ts';
import { runPipeline } from '../pipeline/jobs.ts';

const curHourIso = () => new Date(Math.floor(Date.now() / 3600_000) * 3600_000).toISOString();
const parseLoc = (l: LocationRow) => ({
  id: l.id, name: l.name, nameKa: l.name_ka, waterType: l.water_type, waterBody: l.water_body, region: l.region,
  lat: l.lat, lon: l.lon, elevation: l.elevation_m, access: JSON.parse(l.access), facilities: JSON.parse(l.facilities),
  boatLaunch: !!l.boat_launch, safety: l.safety, coordVerified: !!l.coord_verified, source: l.source,
});

const SCORE_BANDS = [
  { min: 90, label: 'Excellent', color: '#1a9850' },
  { min: 75, label: 'Very good', color: '#66bd63' },
  { min: 60, label: 'Good', color: '#a6d96a' },
  { min: 40, label: 'Moderate', color: '#fee08b' },
  { min: 20, label: 'Poor', color: '#f46d43' },
  { min: 0, label: 'Very poor', color: '#d73027' },
];

const reportHits = new Map<string, number[]>();

export async function routes(app: FastifyInstance) {
  app.get('/api/meta', async () => ({
    modelVersion: MODEL_VERSION,
    scoreBands: SCORE_BANDS,
    calibration: calibrationStatus(),
    species: SPECIES.map((s) => ({
      id: s.id, nameEn: s.nameEn, nameKa: s.nameKa, latin: s.latin, waterTypes: s.waterTypes,
      techniques: [...new Set(s.tackle.map((t) => t.technique))],
    })),
    techniques: [...new Set(SPECIES.flatMap((s) => s.tackle.map((t) => t.technique)))].sort(),
    regions: [...new Set(getLocations().map((l) => l.region))].sort(),
    waterTypes: ['river', 'lake', 'reservoir', 'pond', 'mountain_lake'],
  }));

  app.get('/api/locations', async () => {
    const cur = curHourIso();
    const preds = new Map((db.prepare('SELECT location_id, score, confidence, water_temp_c, detail, computed_at FROM predictions WHERE ts = ?').all(cur) as any[])
      .map((r) => [r.location_id, r]));
    const weather = new Map((db.prepare('SELECT location_id, temp_c, wind_ms, gust_ms, precip_mm, cloud_pct, weather_code, retrieved_at FROM weather_hourly WHERE ts = ?').all(cur) as any[])
      .map((r) => [r.location_id, r]));
    return getLocations().map((l) => {
      const p = preds.get(l.id);
      const w = weather.get(l.id);
      const detail = p ? JSON.parse(p.detail) : null;
      return {
        ...parseLoc(l),
        species: getLocationSpecies(l.id).map((s) => s.speciesId),
        now: p ? {
          score: p.score, label: scoreLabel(p.score), confidence: p.confidence, waterTempC: p.water_temp_c,
          speciesScores: detail.s, safety: detail.safety, computedAt: p.computed_at,
        } : null,
        weather: w ? { tempC: w.temp_c, windMs: w.wind_ms, gustMs: w.gust_ms, precipMm: w.precip_mm, cloudPct: w.cloud_pct, code: w.weather_code, retrievedAt: w.retrieved_at } : null,
      };
    });
  });

  /** Compact hourly score grid for the timeline: all locations × next N hours. */
  app.get<{ Querystring: { species?: string; hours?: string } }>('/api/scores/grid', async (req) => {
    const hours = Math.min(384, Math.max(1, Number(req.query.hours ?? 168)));
    const start = Date.parse(curHourIso()) - 6 * 3600_000;
    const hourList = Array.from({ length: hours + 6 }, (_, i) => new Date(start + i * 3600_000).toISOString());
    const index = new Map(hourList.map((h, i) => [h, i]));
    const rows = db.prepare('SELECT location_id, ts, score, confidence, detail FROM predictions WHERE ts >= ? AND ts <= ?')
      .all(hourList[0], hourList[hourList.length - 1]) as any[];
    const scores: Record<string, (number | null)[]> = {};
    const conf: Record<string, (number | null)[]> = {};
    const sp = req.query.species;
    for (const r of rows) {
      const i = index.get(r.ts);
      if (i === undefined) continue;
      scores[r.location_id] ??= Array(hourList.length).fill(null);
      conf[r.location_id] ??= Array(hourList.length).fill(null);
      const v = sp ? JSON.parse(r.detail).s[sp] ?? null : r.score;
      scores[r.location_id][i] = v == null ? null : Math.round(v);
      conf[r.location_id][i] = r.confidence;
    }
    return { hours: hourList, nowIndex: 6, species: sp ?? null, scores, confidence: conf };
  });

  app.get<{ Params: { id: string }; Querystring: { species?: string } }>('/api/locations/:id', async (req, reply) => {
    const loc = getLocation(req.params.id);
    if (!loc) return reply.code(404).send({ error: 'Location not found' });
    const r = computeLocation(loc, req.query.species || undefined);
    const now = Date.now();
    const cur = curHourIso();
    let ni = r.preds.findIndex((p) => p.ts === cur);
    if (ni < 0) ni = r.preds.findIndex((p) => Date.parse(p.ts) >= now - 3600_000);
    if (ni < 0) return reply.code(503).send({ error: 'No weather data yet for this location — pipeline has not run.' });

    const cal = currentCalibration();
    const p = r.preds[ni], c = r.conds[ni], w = r.weatherRows[ni];
    const todayLocal = localParts(new Date(now).toISOString()).date;
    const startToday = r.preds.findIndex((x) => localParts(x.ts).date === todayLocal);

    // Daily summaries with best windows, straight from hourly predictions.
    const byDay = new Map<string, number[]>();
    r.preds.forEach((x, i) => {
      if (Date.parse(x.ts) < now - 3600_000) return;
      const d = localParts(x.ts).date;
      (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(i);
    });
    const daily = [...byDay.entries()].map(([date, idx]) => {
      const hrs = idx.map((i) => ({ ts: r.preds[i].ts, score: r.preds[i].score }));
      const spMax: Record<string, number> = {};
      for (const i of idx) for (const s of r.preds[i].species) spMax[s.id] = Math.max(spMax[s.id] ?? 0, Math.round(s.score));
      const temps = idx.map((i) => r.conds[i].w.tempC).filter((x): x is number => x != null);
      const lead = r.conds[idx[0]].leadHours;
      return {
        date,
        best: Math.round(Math.max(...hrs.map((h) => h.score))),
        mean: Math.round(hrs.reduce((a, b) => a + b.score, 0) / hrs.length),
        confidence: Math.round((idx.reduce((a, i) => a + r.preds[i].confidence, 0) / idx.length) * 100) / 100,
        windows: bestWindows(hrs, undefined, 2),
        tempMin: temps.length ? Math.min(...temps) : null,
        tempMax: temps.length ? Math.max(...temps) : null,
        precipMm: Math.round(idx.reduce((a, i) => a + (r.conds[i].w.precipMm ?? 0), 0) * 10) / 10,
        windMax: Math.max(...idx.map((i) => r.conds[i].w.windMs ?? 0)),
        species: spMax,
        hoursCovered: idx.length,
        basis: lead <= 72 ? 'forecast' : lead <= 168 ? 'forecast (medium range)' : 'forecast (extended — low reliability)',
      };
    }).filter((d) => d.hoursCovered >= 6);

    const hourly = r.preds.slice(Math.max(0, startToday), ni + 49).map((x, k) => {
      const i = Math.max(0, startToday) + k;
      const cc = r.conds[i];
      return {
        ts: x.ts, score: x.score, confidence: x.confidence,
        kind: cc.leadHours <= 0 ? 'analysis' : 'forecast',
        tempC: cc.w.tempC, windMs: cc.w.windMs, gustMs: cc.w.gustMs, precipMm: cc.w.precipMm, cloudPct: cc.w.cloudPct,
        pressureHpa: cc.w.pressureHpa, waterTempC: cc.waterTempC, code: cc.w.weatherCode,
        species: Object.fromEntries(x.species.map((s) => [s.id, Math.round(s.score)])),
      };
    });

    const hindcastMonthly = db.prepare(`SELECT substr(date, 6, 2) AS m, species FROM daily_scores WHERE location_id = ? AND kind = 'hindcast'`).all(loc.id) as any[];
    const spMonthly: Record<string, number[][]> = {};
    for (const row of hindcastMonthly) {
      const m = Number(row.m) - 1;
      for (const [sid, v] of Object.entries(JSON.parse(row.species) as Record<string, number>)) {
        spMonthly[sid] ??= Array.from({ length: 12 }, () => []);
        spMonthly[sid][m].push(v);
      }
    }
    const reportRows = db.prepare(`SELECT species_id, COUNT(*) AS n, SUM(caught) AS caught FROM catch_reports WHERE location_id = ? AND status != 'rejected' GROUP BY species_id`).all(loc.id) as any[];

    const species = r.species.map((ls) => {
      const s = SPECIES_BY_ID.get(ls.speciesId)!;
      const sc = p.species.find((x) => x.id === s.id);
      const tk = pickTackle(s, { waterTempC: c.waterTempC, turbidity: c.turbidity, ice: c.ice, night: c.astro.sunAltDeg < -6, month: c.local.month });
      const today = r.preds.slice(Math.max(0, startToday), Math.max(0, startToday) + 24).map((x) => ({ ts: x.ts, score: x.species.find((y) => y.id === s.id)?.score ?? 0 }));
      const rep = reportRows.find((x) => x.species_id === s.id);
      return {
        id: s.id, nameEn: s.nameEn, nameKa: s.nameKa, latin: s.latin,
        abundance: ls.abundance, evidence: ls.evidence,
        score: sc ? Math.round(sc.score) : null, activity: sc?.activity ?? null,
        activityLabel: sc ? (sc.activity >= 0.8 ? 'High' : sc.activity >= 0.6 ? 'Moderate' : sc.activity >= 0.4 ? 'Low' : 'Very low') : null,
        temp: s.temp, spawnMonths: s.spawnMonths, monthly: s.monthly,
        feeding: s.feeding, bestHoursNote: s.bestHoursNote,
        bestHoursToday: bestWindows(today, undefined, 2),
        tackleNow: tk,
        allTechniques: [...new Set(s.tackle.map((t) => t.technique))],
        explanation: sc ? explain(sc) : null,
        hindcastMonthly: spMonthly[s.id]?.map((a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null)) ?? null,
        reports: rep ? { total: rep.n, successful: rep.caught } : { total: 0, successful: 0 },
      };
    });

    const latestHydro = loc.water_type === 'river'
      ? db.prepare(`SELECT date, discharge_m3s, retrieved_at, quality FROM hydro_daily WHERE location_id = ? AND date <= ? ORDER BY date DESC LIMIT 1`).get(loc.id, todayLocal) as any
      : null;
    const retrievedAt = r.weatherRows.reduce((m, x) => (x.retrieved_at > m ? x.retrieved_at : m), '');
    const ageMin = retrievedAt ? Math.round((now - Date.parse(retrievedAt)) / 60000) : null;
    const st = sunTimes(new Date(now), loc.lat, loc.lon);
    const top = p.species[0];

    return {
      location: parseLoc(loc),
      now: {
        ts: p.ts,
        score: Math.round(p.score),
        label: scoreLabel(p.score),
        confidence: p.confidence,
        confidenceLabel: confidenceLabel(p.confidence),
        probability: probabilityFor(p.score, cal),
        probabilityNote: calibrationStatus().message,
        safety: p.safety,
        topSpecies: top?.id ?? null,
        explanation: top ? explain(top) : { positive: [], negative: [] },
        weather: {
          tempC: c.w.tempC, humidity: c.w.humidity, pressureHpa: c.w.pressureHpa,
          pressureTrend3h: c.pressureTrend3h, pressureTrend24h: c.pressureTrend24h,
          windMs: c.w.windMs, windDir: c.w.windDir, gustMs: c.w.gustMs, cloudPct: c.w.cloudPct,
          precipMm: c.w.precipMm, rain24h: c.rain24h, rain72h: c.rain72h, code: c.w.weatherCode,
          source: w.source_id, retrievedAt: w.retrieved_at, quality: w.quality,
        },
        water: {
          tempC: c.waterTempC, tempMethod: 'modeled (Mohseni air→water, smoothed air temperature)',
          ice: c.ice, turbidityIndex: Math.round(c.turbidity * 100) / 100,
          dischargeM3s: latestHydro?.discharge_m3s ?? null, dischargeRatio: c.dischargeRatio,
          dischargeSource: latestHydro ? 'Copernicus GloFAS (modelled)' : null, dischargeRetrievedAt: latestHydro?.retrieved_at ?? null,
        },
        astronomy: { ...st, moonPhaseName: moonPhaseName(st.moonPhase), solunar: Math.round(c.astro.solunar * 100) / 100 },
      },
      recommendation: { today: recommendForDay(r, 0, now), tomorrow: recommendForDay(r, 1, now) },
      hourly,
      daily,
      species,
      dataStatus: {
        modelVersion: MODEL_VERSION,
        predictionTimestamp: nowIso(),
        weatherSource: w.source_id,
        weatherRetrievedAt: retrievedAt,
        weatherAgeMin: ageMin,
        stale: ageMin == null || ageMin > 180,
        hasDischarge: r.hasDischarge,
        verifiedReports: r.reportsCount,
        calibration: calibrationStatus(),
      },
    };
  });

  app.get<{ Params: { id: string } }>('/api/locations/:id/analytics', async (req, reply) => {
    const loc = getLocation(req.params.id);
    if (!loc) return reply.code(404).send({ error: 'Location not found' });
    const rows = db.prepare(`SELECT date, kind, best_score, mean_score, best_hour, temp_mean_c, precip_mm, species FROM daily_scores
      WHERE location_id = ? ORDER BY date`).all(loc.id) as any[];
    // Prefer forecast for future dates and hindcast for the past; forecast-of-the-day is kept as record where no hindcast exists yet.
    const rank: Record<string, number> = { hindcast: 3, analysis: 2, forecast: 1 };
    const byDate = new Map<string, any>();
    for (const r of rows) {
      const ex = byDate.get(r.date);
      if (!ex || (rank[r.kind] ?? 0) > (rank[ex.kind] ?? 0)) byDate.set(r.date, r);
    }
    const daily = [...byDate.values()].map((r) => ({
      date: r.date, kind: r.kind, best: Math.round(r.best_score), mean: Math.round(r.mean_score), bestHour: r.best_hour,
      tempC: r.temp_mean_c == null ? null : Math.round(r.temp_mean_c * 10) / 10, precipMm: Math.round((r.precip_mm ?? 0) * 10) / 10,
      species: JSON.parse(r.species),
    }));
    const monthly = new Map<string, { best: number[]; mean: number[]; temp: number[]; precip: number; kinds: Set<string>; species: Record<string, number[]> }>();
    for (const d of daily) {
      const m = d.date.slice(0, 7);
      let e = monthly.get(m);
      if (!e) { e = { best: [], mean: [], temp: [], precip: 0, kinds: new Set(), species: {} }; monthly.set(m, e); }
      e.best.push(d.best); e.mean.push(d.mean); if (d.tempC != null) e.temp.push(d.tempC); e.precip += d.precipMm; e.kinds.add(d.kind);
      for (const [k, v] of Object.entries(d.species as Record<string, number>)) (e.species[k] ??= []).push(v);
    }
    const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
    return {
      location: { id: loc.id, name: loc.name },
      notice: 'Past dates are model hindcasts (ERA5 reanalysis, or recent weather analysis for the last ~2 weeks): what the model would have predicted, not observed catches. Future dates are forecasts.',
      daily,
      monthly: [...monthly.entries()].map(([month, e]) => ({
        month, days: e.best.length, meanScore: avg(e.mean), meanBest: avg(e.best), tempC: avg(e.temp),
        precipMm: Math.round(e.precip), kinds: [...e.kinds],
        species: Object.fromEntries(Object.entries(e.species).map(([k, v]) => [k, avg(v)])),
      })),
    };
  });

  app.get<{ Params: { id: string }; Querystring: { from?: string; to?: string } }>('/api/locations/:id/export.csv', async (req, reply) => {
    const loc = getLocation(req.params.id);
    if (!loc) return reply.code(404).send({ error: 'Location not found' });
    const from = req.query.from ?? '0000-01-01', to = req.query.to ?? '9999-12-31';
    const rows = db.prepare(`SELECT date, kind, model_version, best_score, mean_score, best_hour, temp_mean_c, precip_mm, species
      FROM daily_scores WHERE location_id = ? AND date BETWEEN ? AND ? ORDER BY date, kind`).all(loc.id, from, to) as any[];
    const spIds = getLocationSpecies(loc.id).map((s) => s.speciesId);
    const header = ['date', 'data_kind', 'model_version', 'best_score', 'mean_score', 'best_hour_local', 'air_temp_mean_c', 'precip_mm', ...spIds.map((s) => `score_${s}`)];
    const lines = [header.join(',')];
    for (const r of rows) {
      const sp = JSON.parse(r.species);
      lines.push([r.date, r.kind, r.model_version, r.best_score.toFixed(1), r.mean_score.toFixed(1), r.best_hour ?? '',
        r.temp_mean_c?.toFixed(1) ?? '', r.precip_mm?.toFixed(1) ?? '', ...spIds.map((s) => sp[s] ?? '')].join(','));
    }
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${loc.id}-fishing-scores.csv"`);
    return lines.join('\n');
  });

  app.get<{ Querystring: { ids?: string; species?: string } }>('/api/compare', async (req, reply) => {
    const ids = (req.query.ids ?? '').split(',').filter(Boolean).slice(0, 4);
    if (ids.length < 2) return reply.code(400).send({ error: 'Provide 2–4 location ids' });
    const today = localParts(new Date().toISOString()).date;
    return ids.map((id) => {
      const loc = getLocation(id);
      if (!loc) return { id, error: 'not found' };
      const days = db.prepare(`SELECT date, best_score, mean_score, best_hour, species FROM daily_scores WHERE location_id = ? AND kind = 'forecast' AND date >= ? ORDER BY date LIMIT 7`).all(id, today) as any[];
      const sp = req.query.species;
      return {
        id, name: loc.name, region: loc.region, waterType: loc.water_type,
        days: days.map((d) => ({ date: d.date, best: Math.round(sp ? JSON.parse(d.species)[sp] ?? 0 : d.best_score), mean: Math.round(d.mean_score), bestHour: d.best_hour })),
      };
    });
  });

  app.post<{ Body: any }>('/api/reports', async (req, reply) => {
    const ip = req.ip;
    const hits = (reportHits.get(ip) ?? []).filter((t) => Date.now() - t < 3600_000);
    if (hits.length >= 20) return reply.code(429).send({ error: 'Too many reports; try again later.' });
    const b: any = req.body ?? {};
    const loc = typeof b.locationId === 'string' ? getLocation(b.locationId) : undefined;
    if (!loc) return reply.code(400).send({ error: 'Unknown locationId' });
    const fished = Date.parse(b.fishedAt);
    if (!Number.isFinite(fished) || fished > Date.now() + 3600_000 || fished < Date.now() - 30 * 86400_000)
      return reply.code(400).send({ error: 'fishedAt must be within the last 30 days' });
    if (typeof b.caught !== 'boolean') return reply.code(400).send({ error: 'caught must be true or false' });
    if (b.speciesId && !SPECIES_BY_ID.has(b.speciesId)) return reply.code(400).send({ error: 'Unknown speciesId' });
    const hour = new Date(Math.floor(fished / 3600_000) * 3600_000).toISOString();
    const snap = (db.prepare('SELECT score, model_version FROM prediction_snapshots WHERE location_id = ? AND ts = ?').get(loc.id, hour)
      ?? db.prepare('SELECT score, model_version FROM predictions WHERE location_id = ? AND ts = ?').get(loc.id, hour)) as any;
    const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : null);
    const res = db.prepare(`INSERT INTO catch_reports(location_id, fished_at, duration_min, caught, species_id, count, technique, bait, notes, status, score_at_time, model_version, created_at)
      VALUES (?,?,?,?,?,?,?,?,?, 'pending', ?, ?, ?)`).run(
      loc.id, new Date(fished).toISOString(), Number.isFinite(b.durationMin) ? Math.min(1440, Math.max(0, Math.round(b.durationMin))) : null,
      b.caught ? 1 : 0, b.speciesId ?? null, Number.isFinite(b.count) ? Math.min(500, Math.max(0, Math.round(b.count))) : null,
      str(b.technique, 80), str(b.bait, 80), str(b.notes, 1000), snap?.score ?? null, snap?.model_version ?? null, nowIso());
    hits.push(Date.now()); reportHits.set(ip, hits);
    return { id: Number(res.lastInsertRowid), status: 'pending', message: 'Thanks! Your report will be used for calibration once verified.' };
  });

  app.get('/api/status', async () => {
    const sources = db.prepare('SELECT * FROM sources ORDER BY domain, id').all();
    const jobs = db.prepare(`SELECT j.* FROM job_runs j JOIN (SELECT job, MAX(id) AS id FROM job_runs GROUP BY job) l ON j.id = l.id ORDER BY j.job`).all();
    const counts = {
      locations: (db.prepare('SELECT COUNT(*) n FROM locations').get() as any).n,
      weatherRows: (db.prepare('SELECT COUNT(*) n FROM weather_hourly').get() as any).n,
      predictions: (db.prepare('SELECT COUNT(*) n FROM predictions').get() as any).n,
      snapshots: (db.prepare('SELECT COUNT(*) n FROM prediction_snapshots').get() as any).n,
      hindcastDays: (db.prepare(`SELECT COUNT(*) n FROM daily_scores WHERE kind='hindcast'`).get() as any).n,
      reports: (db.prepare('SELECT COUNT(*) n FROM catch_reports').get() as any).n,
    };
    return { modelVersion: MODEL_VERSION, serverTime: nowIso(), sseClients: clientCount(), sources, jobs, counts, calibration: calibrationStatus() };
  });

  app.get('/api/events', (req, reply) => {
    reply.hijack();
    addClient(reply.raw);
  });

  app.post('/api/admin/run-pipeline', async (req, reply) => {
    const token = process.env.ADMIN_TOKEN;
    const local = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1';
    if (token ? req.headers['x-admin-token'] !== token : !local) return reply.code(403).send({ error: 'forbidden' });
    return runPipeline();
  });
}
