# Fishing Intelligence Georgia

AI-powered fishing map, catch-likelihood scoring and predictive analytics for Georgia (the country).

- Interactive map of 35 rivers, lakes and reservoirs with live, species-specific **Fishing Scores**, clustering, heatmap, filters, search, GPS "near me" and a 7-day timeline
- A prediction engine built on real data: Open-Meteo weather (ECMWF/ICON/GFS), MET Norway fallback, Copernicus GloFAS river discharge, ERA5 reanalysis and computed astronomy
- Species models for 15 Georgian fish, each with its own thermal, seasonal, diel, pressure, wind and clarity preferences
- Location profiles with live/48 h/7-day/16-day forecasts, species intelligence, bait and tackle recommendations, and monthly/yearly analytics with CSV export
- **Transparency:** a score is never shown as a catch probability until it is calibrated on ≥ 300 verified catch reports; confidence, data sources, timestamps and quality flags are shown everywhere
- **ქართული / English** — the whole interface, the engine's explanations and recommendations, and species/tackle knowledge are available in both languages
- Accounts with favorites, score alerts and notifications; catch-report moderation with trusted reporters
- OpenStreetMap layers: boat ramps, fishing spots and protected areas; seeded coordinates verified against OSM water bodies

See [PLAN.md](PLAN.md) for the architecture, data-source investigation and roadmap.

## Run locally

Requires Node.js ≥ 22.13 (uses the built-in `node:sqlite`).

```bash
npm install
npm run build        # builds the web app into web/dist
npm start            # API + web on http://localhost:8787, pipeline runs every 15 min
```

Development with hot reload (two terminals):

```bash
npm run dev:server   # API on :8787
npm run dev:web      # Vite on :5173, proxies /api to :8787
```

Tests: `npm test`

### Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `DB_PATH` | `server/data/fishing.db` | SQLite database file |
| `PIPELINE_INTERVAL_MIN` | `15` | Pipeline cadence |
| `DISABLE_SCHEDULER` | — | Set to `1` to serve without background jobs |
| `FI_CONTACT` | repo URL | Contact info in the User-Agent (required by MET Norway's terms) |
| `ADMIN_TOKEN` | — | Protects `POST /api/admin/run-pipeline` (otherwise localhost only) |
| `ADMIN_EMAIL` | — | The account registered with this email becomes admin. **If unset, the first account registered becomes admin.** |

### AI fishing assistant

The assistant (🎣 button) answers questions such as "Where should I fish tomorrow morning?" in Georgian or English,
using the platform's own data through read-only tools. It can run on several AI providers (`ASSISTANT_PROVIDER`):

| Provider | Setting | Cost |
|---|---|---|
| **Google Gemini** (default) | `GEMINI_API_KEY` — free key from https://aistudio.google.com/apikey · model `gemini-helium` (minimal thinking, ~7 s per answer) | Free within Google's rate limits. On the free tier Google may use the questions to improve its products; the chat says so. |
| Any OpenAI-compatible API (Groq, OpenRouter, local Ollama…) | `ASSISTANT_PROVIDER=openai`, `OPENAI_COMPAT_BASE_URL`, `OPENAI_COMPAT_API_KEY`, `ASSISTANT_MODEL` | Depends on the provider |
| Anthropic Claude | `ASSISTANT_PROVIDER=anthropic` + credentials below · model `claude-haiku-5-5` | Paid, a fraction of a cent per question |

`ASSISTANT_MODEL` overrides the default model of any provider.

**Free setup:** copy `server/.env.example` to `server/.env`, put your key after `GEMINI_API_KEY=`, and (re)start the
server. The server reads `server/.env` at startup; git ignores that file, so the key never reaches GitHub.

To use Claude instead:

set `ASSISTANT_PROVIDER=anthropic` and give the **server** Anthropic credentials, either way:

1. `ant auth login` (Anthropic CLI; sign in with a Claude Console account — the SDK picks it up automatically), or
2. an API key from https://platform.claude.com/keys/api-keys, set only for the server process:

```powershell
$env:ANTHROPIC_API_KEY = "<your key>"; npm start
```

Usage is billed to your Claude Console organization. Limits: 15 messages/hour anonymous, 60 signed-in, 200 for
moderators (see `server/src/api/assistantRoutes.ts`). Token usage per turn is logged in the `assistant_usage` table.
Smoke-test the tools without the API: `npx tsx scripts/assistant-smoke.ts` (in `server/`, with `DISABLE_SCHEDULER=1`).

### Continuous integration

- `.github/workflows/ci.yml` — typecheck, unit tests and web build on every push and pull request (no credentials).
- `.github/workflows/assistant-live.yml` — asks the live assistant one English and one Georgian question and reports
  answers and cost in the job summary. It signs in to Claude with **Workload Identity Federation** (GitHub OIDC), so no
  API key is stored. Configure the repository variables listed at the top of that file; the job is skipped until then.

### Maintenance commands

```bash
npm run cli -w server -- osm-import          # import OSM layers and verify coordinates now
npm run cli -w server -- osm-locations --dry-run   # preview lakes/reservoirs/river spots generated from OSM
npm run cli -w server -- osm-locations       # add them (species marked "assumed")
npm run cli -w server -- pipeline            # run one data pipeline pass
npm run cli -w server -- make-admin you@example.com
```

### Roles

| Role | Can |
|---|---|
| user | favorites, alerts, submit reports (pending moderation) |
| trusted | reports count immediately (granted automatically after 10 verified reports with ≤ 1 rejected) |
| moderator | verify / reject reports |
| admin | manage roles, trigger OSM import |

## API

| Endpoint | Description |
|---|---|
| `GET /api/locations` | All locations with the current score and weather |
| `GET /api/scores/grid?species=&hours=168` | Hourly score grid for the map timeline |
| `GET /api/locations/:id` | Full profile: now, recommendation, hourly, daily, species, data status |
| `GET /api/locations/:id/analytics` | Daily and monthly hindcast + forecast series |
| `GET /api/locations/:id/export.csv` | CSV export |
| `GET /api/compare?ids=a,b,c` | 7-day comparison |
| `POST /api/reports` | Submit a catch report |
| `GET /api/status` | Source health, jobs, DB counts, calibration |
| `GET /api/events` | Server-sent events on every pipeline run |
| `GET /api/layers/osm` | OSM boat ramps, fishing spots, protected areas (GeoJSON) |
| `POST /api/auth/register` · `login` · `logout`, `GET /api/auth/me` | Accounts (session cookie) |
| `/api/me/favorites`, `/api/me/alerts`, `/api/me/notifications`, `/api/me/reports` | Personal data |
| `/api/mod/reports`, `/api/admin/users`, `/api/admin/osm-import` | Moderation and administration |

| `POST /api/assistant/chat` | AI assistant turn, streamed as server-sent events (`meta`, `text`, `tool`, `locations`, `done`, `error`) |
| `GET /api/assistant/status` | Model, credential hint and your hourly usage |

All read endpoints accept `?lang=ka` or `?lang=en`.

## Data attribution

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0) and MET Norway (CC BY 4.0).
River discharge: Copernicus Emergency Management Service GloFAS via Open-Meteo. Historical weather: ERA5 (Copernicus C3S).
Map tiles: OpenFreeMap / OpenMapTiles, map data © OpenStreetMap contributors. Species photos: Wikipedia.

Location coordinates are approximate and are being verified against OpenStreetMap. Fishing regulations are not
yet included: always check current rules with the Ministry of Environmental Protection and Agriculture of Georgia.
