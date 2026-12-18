/**
 * Read-only tools the assistant can call. Every tool answers from the platform's own data:
 * most go through the public REST API (via Fastify inject), so the assistant sees exactly
 * what the app shows — same engine, same labels, same caveats.
 */
import type { FastifyInstance } from 'fastify';
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { db } from '../db/db.ts';
import { SPECIES, SPECIES_BY_ID } from '../domain/species.ts';
import { speciesName, speciesTexts } from '../domain/species.ka.ts';
import { localParts } from '../engine/conditions.ts';
import { computeLocation, getLocation, getLocations } from '../engine/run.ts';
import { pickTackle, scoreLabel } from '../engine/score.ts';
import { render } from '../i18n/messages.ts';
import type { Lang } from '../i18n/messages.ts';

const WATER_TYPES = ['river', 'lake', 'reservoir', 'pond', 'mountain_lake'] as const;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const speciesId = z.string().refine((s) => SPECIES_BY_ID.has(s), 'unknown species_id');
const locationId = z.string().refine((s) => !!getLocation(s), 'unknown location_id');
const point = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });

const hh = (iso: string) => `${String(localParts(iso).hour).padStart(2, '0')}:00`;
const localStamp = (iso: string) => `${localParts(iso).date} ${hh(iso)}`;
function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}
/** Local (UTC+4) date + hour → UTC ISO hour. */
const localToUtc = (date: string, hour: number) => new Date(Date.parse(`${date}T00:00:00Z`) + (hour - 4) * 3600_000).toISOString();
const reliability = (leadH: number) => (leadH <= 0 ? 'observed-analysis' : leadH <= 72 ? 'forecast (good reliability)' : leadH <= 168 ? 'medium-range forecast (moderate reliability)' : 'extended forecast (low reliability)');

export interface ToolCtx { app: FastifyInstance; lang: Lang; userLocation: { lat: number; lon: number } | null }

interface ToolDef<S extends z.ZodTypeAny> {
  name: string;
  label: Record<Lang, string>;
  description: string;
  schema: S;
  input_schema: Anthropic.Tool.InputSchema;
  run: (input: z.infer<S>, ctx: ToolCtx) => Promise<unknown>;
}
const def = <S extends z.ZodTypeAny>(d: ToolDef<S>) => d;

async function api(ctx: ToolCtx, url: string) {
  const sep = url.includes('?') ? '&' : '?';
  const res = await ctx.app.inject({ method: 'GET', url: `${url}${sep}lang=${ctx.lang}` });
  if (res.statusCode >= 400) throw new Error(`${url} → HTTP ${res.statusCode}: ${res.body.slice(0, 200)}`);
  return res.json();
}

const pointSchema = { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' } }, required: ['lat', 'lon'] };

export const TOOLS = [
  def({
    name: 'find_best_locations',
    label: { en: 'Ranking locations', ka: 'ადგილების შეფასება' },
    description:
      'Rank fishing locations by their best predicted Fishing Score inside a time window. Use for "where should I fish tomorrow / this weekend / within 50 km / for carp". ' +
      'Dates are local Georgian dates (YYYY-MM-DD, Asia/Tbilisi). Hours are local 0-23 and inclusive. Defaults: the next 24 hours, all species. ' +
      'Returns each location with its best hour, score, label, confidence, most active species, recommended bait/technique/tackle for that hour, modeled water temperature, safety warnings and data reliability. Predictions exist up to ~16 days ahead.',
    schema: z.object({
      start_date: DATE.optional(), end_date: DATE.optional(),
      start_hour: z.number().int().min(0).max(23).optional(), end_hour: z.number().int().min(0).max(23).optional(),
      species_id: speciesId.optional(),
      water_types: z.array(z.enum(WATER_TYPES)).optional(),
      region: z.string().optional(),
      near: point.optional(), max_km: z.number().positive().max(1000).optional(),
      limit: z.number().int().min(1).max(10).optional(),
    }),
    input_schema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Local date YYYY-MM-DD; default today' },
        end_date: { type: 'string', description: 'Local date YYYY-MM-DD, inclusive; default = start_date (or next 24 h if neither given)' },
        start_hour: { type: 'integer', description: 'Local hour 0-23 to start each day (e.g. 5 for early morning)' },
        end_hour: { type: 'integer', description: 'Local hour 0-23 to end each day, inclusive' },
        species_id: { type: 'string', description: 'Score only this species (see species catalog)' },
        water_types: { type: 'array', items: { type: 'string', enum: [...WATER_TYPES] } },
        region: { type: 'string', description: 'Region name in English, e.g. "Kakheti"' },
        near: { ...pointSchema, description: 'Reference point for distance; use the user location when they ask "near me"' },
        max_km: { type: 'number', description: 'Only locations within this straight-line distance of `near`' },
        limit: { type: 'integer', description: 'How many to return (1-10, default 5)' },
      },
    },
    run: async (i, ctx) => {
      const now = Date.now();
      const today = localParts(new Date(now).toISOString()).date;
      let from: string, to: string;
      if (!i.start_date && !i.end_date && i.start_hour === undefined && i.end_hour === undefined) {
        from = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString();
        to = new Date(now + 24 * 3600_000).toISOString();
      } else {
        const sd = i.start_date ?? today, ed = i.end_date ?? sd;
        from = localToUtc(sd, i.start_hour ?? 0);
        to = localToUtc(ed, i.end_hour ?? 23);
      }
      if (to < new Date(now - 3600_000).toISOString()) return { error: 'The window is in the past. Use get_history for past dates.' };
      const near = i.near ?? null;
      if (i.max_km && !near) return { error: 'max_km requires `near` (ask the user to share their location or name a town).' };
      const startH = i.start_hour ?? 0, endH = i.end_hour ?? 23;
      const rows = db.prepare('SELECT location_id, ts, score, confidence, detail FROM predictions WHERE ts >= ? AND ts <= ?').all(from, to) as any[];
      const best = new Map<string, { ts: string; score: number; conf: number; top: string | null }>();
      for (const r of rows) {
        const h = localParts(r.ts).hour;
        if (startH <= endH ? h < startH || h > endH : h < startH && h > endH) continue;
        const d = JSON.parse(r.detail) as { s: Record<string, number> };
        const sc = i.species_id ? d.s[i.species_id] : r.score;
        if (sc == null) continue;
        const cur = best.get(r.location_id);
        if (!cur || sc > cur.score) {
          const top = i.species_id ?? Object.entries(d.s).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
          best.set(r.location_id, { ts: r.ts, score: sc, conf: r.confidence, top });
        }
      }
      const locs = getLocations().filter((l) =>
        (!i.water_types?.length || i.water_types.includes(l.water_type)) &&
        (!i.region || l.region.toLowerCase().includes(i.region.toLowerCase())));
      const out = locs.map((l) => {
        const b = best.get(l.id);
        if (!b) return null;
        const dist = near ? km(near, l) : null;
        if (i.max_km && dist != null && dist > i.max_km) return null;
        return {
          location_id: l.id, name: ctx.lang === 'ka' ? l.name_ka : l.name, region: l.region, water_type: l.water_type,
          best_time_local: localStamp(b.ts), score: Math.round(b.score), label: scoreLabel(b.score, ctx.lang),
          confidence: b.conf, most_active_species: b.top ? speciesName(SPECIES_BY_ID.get(b.top)!, ctx.lang) : null,
          distance_km: dist, data_basis: reliability((Date.parse(b.ts) - now) / 3600_000),
        };
      }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.score - a.score);
      return {
        window_local: `${localStamp(from)} → ${localStamp(to)}`,
        species: i.species_id ?? 'all (location score)',
        note: 'Fishing Score is relative suitability (0-100), not a catch probability.',
        results: out.slice(0, i.limit ?? 5).map((x) => withAdvice(x, best.get(x.location_id)!, ctx)),
        considered: out.length,
      };
    },
  }),

  def({
    name: 'get_location_details',
    label: { en: 'Reading location profile', ka: 'ადგილის პროფილის კითხვა' },
    description:
      'Full current intelligence for one location: score now with confidence and calibration status, safety warnings, factors raising/lowering the score, weather, modeled water temperature, ' +
      'today/tomorrow recommendation (time window, species, bait, technique, tackle), 7-day daily outlook with best hours, and every species there with current activity and tackle.',
    schema: z.object({ location_id: locationId, species_id: speciesId.optional() }),
    input_schema: {
      type: 'object',
      properties: { location_id: { type: 'string' }, species_id: { type: 'string', description: 'Optional: focus the score on one species' } },
      required: ['location_id'],
    },
    run: async (i, ctx) => {
      const p: any = await api(ctx, `/api/locations/${i.location_id}${i.species_id ? `?species=${i.species_id}` : ''}`);
      const win = (w: any) => `${hh(w.start)}–${hh(new Date(Date.parse(w.end) + 3600_000).toISOString())}`;
      return {
        location: { id: p.location.id, name: p.location.name, water_type: p.location.waterType, region: p.location.region, elevation_m: p.location.elevation,
          access: p.location.access, facilities: p.location.facilities, boat_launch: p.location.boatLaunch, safety_note: p.location.safety,
          coordinates: [p.location.lat, p.location.lon], coordinates_verified: p.location.coordVerified },
        now: {
          time_local: localStamp(p.now.ts), score: p.now.score, label: p.now.label, confidence: `${p.now.confidenceLabel} (${Math.round(p.now.confidence * 100)}%)`,
          catch_probability: p.now.probability, calibration: p.now.probabilityNote, safety: p.now.safety,
          raising: p.now.explanation.positive, lowering: p.now.explanation.negative,
          weather: { air_c: p.now.weather.tempC, wind_ms: p.now.weather.windMs, gust_ms: p.now.weather.gustMs, pressure_hpa: p.now.weather.pressureHpa,
            pressure_trend_24h: p.now.weather.pressureTrend24h, cloud_pct: p.now.weather.cloudPct, rain_now_mm: p.now.weather.precipMm, rain_72h_mm: p.now.weather.rain72h },
          water: { temp_c_modeled: p.now.water.tempC, ice_likely: p.now.water.ice, turbidity_index: p.now.water.turbidityIndex, discharge_vs_median: p.now.water.dischargeRatio },
          sun: { sunrise: p.now.astronomy.sunrise && hh(p.now.astronomy.sunrise), sunset: p.now.astronomy.sunset && hh(p.now.astronomy.sunset) },
          moon: p.now.astronomy.moonPhaseName,
        },
        recommendation_today: p.recommendation.today && { headline: p.recommendation.today.headline, bait: p.recommendation.today.bait, technique: p.recommendation.today.technique, tackle: p.recommendation.today.tackle },
        recommendation_tomorrow: p.recommendation.tomorrow && { headline: p.recommendation.tomorrow.headline },
        next_days: p.daily.slice(0, 7).map((d: any) => ({ date: d.date, best: d.best, mean: d.mean, best_hours_local: d.windows.map(win), confidence: d.confidence,
          air_c: [d.tempMin, d.tempMax], rain_mm: d.precipMm, wind_max_ms: d.windMax, basis: d.basis,
          top_species: Object.entries(d.species as Record<string, number>).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s, v]) => `${speciesName(SPECIES_BY_ID.get(s)!, ctx.lang)} ${v}`) })),
        species: p.species.map((s: any) => ({ id: s.id, name: s.name, score_now: s.score, activity: s.activityLabel, presence: s.evidence,
          preferred_water_c: [s.temp.optLo, s.temp.optHi], best_hours_today_local: s.bestHoursToday.map(win), tackle_now: s.tackleNow, verified_reports: s.reports })),
        data: { weather_source: p.dataStatus.weatherSource, weather_age_min: p.dataStatus.weatherAgeMin, stale: p.dataStatus.stale, model: p.dataStatus.modelVersion },
      };
    },
  }),

  def({
    name: 'get_hourly_forecast',
    label: { en: 'Checking hourly forecast', ka: 'საათობრივი პროგნოზის შემოწმება' },
    description: 'Hour-by-hour Fishing Score and weather for one location on one local date (up to ~16 days ahead). Use to answer "morning or evening?" or to pick an exact time.',
    schema: z.object({ location_id: locationId, date: DATE, species_id: speciesId.optional() }),
    input_schema: {
      type: 'object',
      properties: { location_id: { type: 'string' }, date: { type: 'string', description: 'Local date YYYY-MM-DD' }, species_id: { type: 'string' } },
      required: ['location_id', 'date'],
    },
    run: async (i, ctx) => {
      const r = computeLocation(getLocation(i.location_id)!, i.species_id);
      const now = Date.now();
      const hours = r.preds.map((p, k) => ({ p, c: r.conds[k] })).filter(({ p }) => localParts(p.ts).date === i.date);
      if (!hours.length) return { error: `No forecast for ${i.date}. Forecasts cover today to ~16 days ahead.` };
      return {
        location: ctx.lang === 'ka' ? r.loc.name_ka : r.loc.name, date: i.date,
        data_basis: reliability((Date.parse(hours[0].p.ts) - now) / 3600_000),
        hours: hours.map(({ p, c }) => ({
          time: hh(p.ts), score: Math.round(p.score), confidence: p.confidence,
          top_species: p.species[0] ? `${speciesName(SPECIES_BY_ID.get(p.species[0].id)!, ctx.lang)} ${Math.round(p.species[0].score)}` : null,
          air_c: c.w.tempC, water_c_modeled: c.waterTempC == null ? null : Math.round(c.waterTempC * 10) / 10,
          wind_ms: c.w.windMs, rain_mm: c.w.precipMm, cloud_pct: c.w.cloudPct, thunder: (c.w.weatherCode ?? 0) >= 95,
        })),
      };
    },
  }),

  def({
    name: 'compare_locations',
    label: { en: 'Comparing locations', ka: 'ადგილების შედარება' },
    description: 'Compare 2-4 locations: current score plus each of the next 7 days (best-hour score). Optionally for one species.',
    schema: z.object({ location_ids: z.array(locationId).min(2).max(4), species_id: speciesId.optional() }),
    input_schema: {
      type: 'object',
      properties: { location_ids: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 }, species_id: { type: 'string' } },
      required: ['location_ids'],
    },
    run: async (i, ctx) => {
      const rows: any[] = await api(ctx, `/api/compare?ids=${i.location_ids.join(',')}${i.species_id ? `&species=${i.species_id}` : ''}`);
      const cur = new Map(((await api(ctx, '/api/locations')) as any[]).map((l) => [l.id, l.now]));
      return rows.map((r) => ({ location_id: r.id, name: r.name, water_type: r.waterType, score_now: cur.get(r.id)?.score ?? null,
        days: r.days.map((d: any) => ({ date: d.date, best: d.best, best_hour_local: d.bestHour })) }));
    },
  }),

  def({
    name: 'get_species_guide',
    label: { en: 'Reading species guide', ka: 'სახეობის გზამკვლევის კითხვა' },
    description: 'Biology and tackle knowledge for a species: preferred water temperature, seasonal activity by month, spawning months, feeding, timing, and all bait/technique/tackle rules with the conditions they apply to.',
    schema: z.object({ species_id: speciesId }),
    input_schema: { type: 'object', properties: { species_id: { type: 'string' } }, required: ['species_id'] },
    run: async (i, ctx) => {
      const s = SPECIES_BY_ID.get(i.species_id)!;
      const tx = speciesTexts(s, ctx.lang);
      return {
        name: speciesName(s, ctx.lang), latin: s.latin, water_types: s.waterTypes,
        preferred_water_c: [s.temp.optLo, s.temp.optHi], spawning_months: s.spawnMonths,
        seasonal_activity_jan_to_dec: s.monthly, diel_activity: s.light, ice_fishing: s.iceFishing,
        feeding: tx.feeding, best_hours: tx.bestHoursNote,
        tackle_rules: s.tackle.map((r, k) => ({ applies_when: r.when ?? 'default', ...tx.tackle[k] })),
        found_at: (db.prepare('SELECT location_id FROM location_species WHERE species_id = ?').all(i.species_id) as any[]).map((x) => x.location_id),
      };
    },
  }),

  def({
    name: 'get_history',
    label: { en: 'Looking at history', ka: 'ისტორიის ნახვა' },
    description: 'Past model hindcasts for a location (ERA5 reanalysis — what the model would have predicted, NOT observed catches): monthly averages over the last year, and for a chosen month the best and worst days.',
    schema: z.object({ location_id: locationId, month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
    input_schema: {
      type: 'object',
      properties: { location_id: { type: 'string' }, month: { type: 'string', description: 'YYYY-MM to get best/worst days of that month' } },
      required: ['location_id'],
    },
    run: async (i, ctx) => {
      const a: any = await api(ctx, `/api/locations/${i.location_id}/analytics`);
      const days = i.month ? a.daily.filter((d: any) => d.date.startsWith(i.month!)) : [];
      const sorted = [...days].sort((x: any, y: any) => y.best - x.best);
      return {
        notice: a.notice,
        monthly: a.monthly.map((m: any) => ({ month: m.month, avg_score: m.meanScore, avg_daily_best: m.meanBest, air_c: m.tempC, rain_mm: m.precipMm, days: m.days })),
        ...(i.month ? { month: i.month, best_days: sorted.slice(0, 3).map((d: any) => ({ date: d.date, best: d.best, best_hour: d.bestHour })),
          worst_days: sorted.slice(-3).map((d: any) => ({ date: d.date, best: d.best })) } : {}),
      };
    },
  }),
];

/**
 * Add what an angler needs for the best hour (bait, technique, tackle, water temperature, safety),
 * so a broad "where should I fish" question can be answered without a second tool call.
 */
function withAdvice<T extends { location_id: string }>(row: T, b: { ts: string; top: string | null }, ctx: ToolCtx) {
  try {
    const r = computeLocation(getLocation(row.location_id)!);
    const k = r.preds.findIndex((p) => p.ts === b.ts);
    if (k < 0 || !b.top) return row;
    const c = r.conds[k];
    const sp = SPECIES_BY_ID.get(b.top)!;
    const ti = pickTackle(sp, { waterTempC: c.waterTempC, turbidity: c.turbidity, ice: c.ice, night: c.astro.sunAltDeg < -6, month: c.local.month });
    const tk = speciesTexts(sp, ctx.lang).tackle[ti];
    return {
      ...row,
      bait: tk.bait, technique: tk.technique, tackle: tk.tackle,
      water_c_modeled: c.waterTempC == null ? null : Math.round(c.waterTempC * 10) / 10,
      air_c: c.w.tempC, wind_ms: c.w.windMs,
      safety: r.preds[k].safety.map((m) => render(ctx.lang, m)),
    };
  } catch {
    return row;
  }
}

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** Tool definitions for the API (stable order keeps the prompt cache warm). */
export const API_TOOLS: Anthropic.Beta.BetaTool[] = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: t.input_schema,
  eager_input_streaming: true,
}));

/** Static catalogs for the system prompt (stable → cacheable). */
export function catalogText() {
  const locs = getLocations()
    .map((l) => `${l.id} | ${l.name} | ${l.name_ka} | ${l.water_type} | ${l.region} | ${l.lat.toFixed(2)},${l.lon.toFixed(2)}`)
    .join('\n');
  const species = SPECIES.map((s) => `${s.id} | ${s.nameEn} | ${s.nameKa}`).join('\n');
  return { locs, species };
}

/** Collect location ids mentioned in a tool result (for "show on map" chips). */
export function locationIdsIn(result: unknown): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'location_id' || k === 'id') && typeof x === 'string' && getLocation(x)) ids.add(x);
        else walk(x);
      }
    }
  };
  walk(result);
  return [...ids];
}
