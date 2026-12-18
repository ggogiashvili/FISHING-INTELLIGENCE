# Fishing Intelligence Georgia — Architecture & Delivery Plan

> AI-powered fishing map, catch-likelihood scoring and predictive analytics for Georgia (the country),
> designed to expand internationally. Functional reference: satevzao.ge/map (no branding/design reuse).

---

## 0. Guiding principles

1. **Never fake data.** Every number shown has a source, an observation time, a retrieval time and a
   quality flag. Modeled values (e.g. water temperature) are labeled *modeled*, not *measured*.
2. **Score ≠ probability.** The *Fishing Score* (0–100) is a relative suitability index. A *catch
   probability* (%) is only shown once a calibration model has been fitted on enough verified catch
   outcomes (target: ≥ 300 verified reports, ≥ 50 per outcome class, Brier score tracked). Until then the
   UI shows "Not yet calibrated (n / 300 verified reports)".
3. **Uncertainty is visible.** Each prediction carries a confidence level that drops with forecast lead
   time, modeled inputs, missing hydrology, and weak species-presence evidence.
4. **Four kinds of data are always distinguished:** observation · weather forecast · model prediction ·
   historical statistic (incl. model hindcast).
5. **No single point of failure.** Every data domain has a primary and a fallback provider.

---

## 1. Data-source investigation (honest status)

| Domain | Provider | Access | Coverage / cadence | License / limits | Status |
|---|---|---|---|---|---|
| Weather forecast | **Open-Meteo Forecast API** | Free JSON, no key | Global, hourly, 16 days, `past_days` up to 92; models incl. **ECMWF IFS 0.25°**, ICON, GFS; updated ~hourly | CC BY 4.0; free tier non-commercial (~10k calls/day); commercial needs paid plan | **Integrated (primary)** |
| Weather forecast | **MET Norway Locationforecast 2.0** | Free JSON, no key | Global, hourly ~2.5 days then 6-hourly to 9 days; supports `If-Modified-Since`/`Expires` | CC BY 4.0; must send identifying User-Agent, respect `Expires` | **Integrated (fallback)** |
| ECMWF raw | ECMWF Open Data | GRIB2 files | 0.25°, 4 runs/day | CC BY 4.0 | Consumed via Open-Meteo (`ecmwf_ifs025`); raw GRIB ingest = Phase 4 |
| Historical weather | **Open-Meteo Archive (ERA5/ERA5-Land)** | Free JSON | 1940→present, ~5-day lag | CC BY 4.0 | **Integrated** (1-year hindcast backfill) |
| River discharge | **Open-Meteo Flood API (GloFAS v4)** | Free JSON | ~5 km grid, daily, reanalysis + forecast | CC BY 4.0 | **Integrated**; small mountain streams poorly resolved → confidence reduced |
| Georgian hydrology | National Environmental Agency (nea.gov.ge / meteo.gov.ge) | Bulletins on website; **no documented public API found** | Daily river levels at gauges | Unknown | **To verify**: request data-sharing agreement; do not scrape without permission |
| Water temperature | — | No open real-time source known for Georgian inland waters | — | — | **Modeled** (Mohseni air→water model, labeled). Phase 3: satellite lake-surface temperature (Copernicus/Landsat) |
| Water quality (DO, pH) | NEA monitoring reports | Periodic PDFs | Sparse | Unknown | Phase 3, manual import where verified |
| Geography | OpenStreetMap (Geofabrik Georgia extract; Overpass for small queries) | Free | Water bodies, `leisure=slipway`, `fishing=*`, `boundary=protected_area` | ODbL (attribution, share-alike for DB) | Phase 2 import; seed list now |
| Protected areas | Agency of Protected Areas (apa.gov.ge); WDPA | Download | Polygons | WDPA non-commercial | Phase 2 |
| Regulations | Ministry of Environmental Protection & Agriculture | Legal texts | Closed seasons, size/bag limits | Public law | **Must be sourced officially** before display; engine supports it, dataset empty until verified |
| Astronomy | Computed locally (SunCalc) | — | Sun/moon times, phase, illumination, altitude | — | **Integrated** |
| Map tiles | OpenFreeMap (vector), OSM raster fallback | Free | Global | ODbL / attribution | **Integrated** |
| Community | Own users | — | Catch reports, outcomes | Own ToS | **Integrated** (anonymous now, accounts Phase 2) |

---

## 2. System architecture

```
                ┌────────────────────────── web (React + Vite + MapLibre) ──────────────────────────┐
                │ Map · clustering · heatmap · filters · search · GPS · timeline · profiles · charts │
                └───────────────▲───────────────────────────────▲───────────────────────────────────┘
                                │ REST /api/*                   │ SSE /api/events (live updates)
┌───────────────────────────────┴───────────────────────────────┴───────────────────────────────────┐
│ server (Node 23 + TypeScript + Fastify)                                                            │
│  api/        REST routes, CSV export                                                               │
│  engine/     water-temp model · factor functions · species scoring · confidence · recommendations  │
│              · calibration (logistic, Brier)                                                       │
│  providers/  openMeteo · metNorway · openMeteoFlood · openMeteoArchive · astronomy                 │
│              all behind a common interface + http client (retry, backoff, rate limit, cache)       │
│  pipeline/   scheduler (every 15 min) → ingest → validate/QC → derive → score → snapshot → notify  │
│  db/         SQLite (node:sqlite, WAL) with portable SQL → PostgreSQL + PostGIS + TimescaleDB      │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Pipeline (every 15 minutes, idempotent, single-flight lock)
1. **Ingest weather** — only if the cached response is older than the provider's update interval
   (Open-Meteo 60 min; MET Norway honors `Expires`). Batched multi-coordinate requests.
2. **Ingest hydrology** — GloFAS daily, refreshed every 6 h.
3. **Validate** — range checks, spike detection, missing-hour detection; quality = `ok | suspect | missing | modeled`.
4. **Derive** — pressure trends (3 h / 24 h), rain totals (24 h / 72 h), modeled water temperature, ice flag, discharge anomaly.
5. **Score** — every location × species × hour for the 16-day horizon.
6. **Snapshot** — store the current-hour nowcast and daily forecast summaries for later accuracy checks.
7. **Notify** — SSE event to connected clients; changes > 10 points flagged.
8. **Monitor** — per-source health (last success, consecutive failures, staleness); automatic fallback.

Daily: hindcast backfill (ERA5), calibration refit, source-health report.

---

## 3. Prediction engine

Per location *L*, species *s*, hour *t*:

```
factor_i(s, conditions) ∈ [0.05, 1]
suitability(s) = exp( Σ w_i · ln factor_i  /  Σ w_i )        weighted geometric mean
score_s        = 100 · suitability(s) · (0.45 + 0.55 · abundance(L, s)) · gates
location score = 0.8 · max_s score_s + 0.2 · mean(top-3 score_s)
```

**Factors** (each species has its own parameters and weights): water temperature vs. species optimum ·
seasonal activity (spawning, pre-/post-spawn feeding) · light / time of day (sun altitude, cloud) ·
pressure level & trend · wind · precipitation & storms · water clarity / flow (discharge anomaly, rain
runoff) · solunar (moon transit, rise/set, phase) · ice cover · fishing pressure (weekend, popularity) ·
historical catch-report evidence (Beta-Binomial posterior).

**Hard gates:** verified closed season → species excluded; thunderstorm / gusts > 17 m/s → safety cap
and warning; ice → only ice-fishing species and techniques.

**Confidence** = weighted mean of: forecast lead time · weather source health · water temp observed vs
modeled · hydrology availability · species-presence evidence · number of local reports.

**Outputs:** score, label, confidence, calibrated probability (or null + reason), best hours, best days,
active species, bait, technique, tackle, top positive/negative factors, data timestamps, model version.

**Learning loop:** catch reports store the score and model version at fishing time → nightly
calibration (logistic regression score→P(catch), reliability bins, Brier score) → new model version
only if it beats the previous one on held-out data.

---

## 4. Delivery phases

| Phase | Scope | Status |
|---|---|---|
| **1 — Core vertical slice** | DB schema, providers (Open-Meteo, MET Norway, GloFAS, astronomy), 15-min pipeline with QC & source health, species knowledge base (15 species), 35 seed locations, scoring engine, REST API, SSE, map with clustering/heatmap/filters/search/GPS/timeline, location profile with live/48 h/7-day/16-day forecast, species intelligence, recommendations, catch reports, comparison, CSV export, 1-year hindcast analytics | **Done (v0.1)** |
| **1b — Georgian / English** | Full UI translation with language switch; server renders engine explanations, recommendations, safety warnings and species knowledge (bait, technique, tackle) in the request language; Georgian basemap labels; built-in Georgian date formatting | **Done (v0.2)** |
| **2 — Accounts & geography** | Email accounts (scrypt, httpOnly session cookies, JSON-only mutations against CSRF, login throttling); roles user → trusted → moderator → admin; favorites; score alerts with in-app notifications (15-min checks, 12 h cooldown); report moderation queue, auto-promotion to trusted after 10 verified reports; weekly OSM import (slipways, fishing spots, protected-area polygons) with coordinate verification that flags rather than moves locations | **Done (v0.2)** |
| **2a — OSM-generated locations** | Lakes and reservoirs (named OSM water polygons ≥ 0.25 km², placed on the shoreline) and river spots (named rivers within 1.5 km of a city/town, ≥ 12 km apart); clipped to Georgia's 11 regions with Abkhazia and South Ossetia excluded; elevation from Open-Meteo; species from basin/water type/elevation rules, marked "assumed"; high alpine lakes (≥ 2,400 m), dried/marsh features and ravine creeks skipped. Weather refresh 120 min and hindcast ≤ 40 locations/day to stay within Open-Meteo's free tier | **Done (v0.3)** |
| 2b — Next | OAuth sign-in, password reset by email, web push notifications (service worker + VAPID), OSM water-body polygons and access points, admin review UI for flagged coordinates | Planned |
| **3a — AI fishing assistant** | Provider-neutral streaming tool-use loop — Google Gemini free tier by default (OpenAI-compatible endpoint), any OpenAI-compatible API, or Claude Haiku 5.5 — on the Messages API; six read-only tools over the platform's own data (rank locations in a time window / near the user, location profile, hourly forecast, compare, species guide, history); bilingual answers; prompt caching (stable system prompt with location/species catalogs, deterministic tools, volatile time/location in a per-turn system note); per-user/IP hourly limits; usage logging; "show on map" chips | **Done (v0.3)** — needs Anthropic credentials on the server |
| 3 — AI assistant & data depth (rest) | Claude-powered assistant using tool calls over the platform's own API (no free-form guessing); NEA hydrology (if agreement); satellite lake temperature; regulations dataset | Planned |
| 4 — Scale & international | PostgreSQL/PostGIS/TimescaleDB, Redis queue (BullMQ), containerised workers, i18n (ka/en/ru), multi-country location and species packs, mobile app (PWA → native) | Planned |

---

## 5. Repository layout

```
server/  src/{api,db,domain,engine,pipeline,providers,realtime}
web/     src/{components,lib}
PLAN.md  README.md
```
