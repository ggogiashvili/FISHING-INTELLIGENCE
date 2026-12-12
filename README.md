# Fishing Intelligence Georgia

AI-powered fishing map, catch-likelihood scoring and predictive analytics for Georgia (the country).

- Interactive map of 35 rivers, lakes and reservoirs with live, species-specific **Fishing Scores**, clustering, heatmap, filters, search, GPS "near me" and a 7-day timeline
- A prediction engine built on real data: Open-Meteo weather (ECMWF/ICON/GFS), MET Norway fallback, Copernicus GloFAS river discharge, ERA5 reanalysis and computed astronomy
- Species models for 15 Georgian fish, each with its own thermal, seasonal, diel, pressure, wind and clarity preferences
- Location profiles with live/48 h/7-day/16-day forecasts, species intelligence, bait and tackle recommendations, and monthly/yearly analytics with CSV export
- **Transparency:** a score is never shown as a catch probability until it is calibrated on ≥ 300 verified catch reports; confidence, data sources, timestamps and quality flags are shown everywhere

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

## Data attribution

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0) and MET Norway (CC BY 4.0).
River discharge: Copernicus Emergency Management Service GloFAS via Open-Meteo. Historical weather: ERA5 (Copernicus C3S).
Map tiles: OpenFreeMap / OpenMapTiles, map data © OpenStreetMap contributors. Species photos: Wikipedia.

Location coordinates are approximate and are being verified against OpenStreetMap. Fishing regulations are not
yet included: always check current rules with the Ministry of Environmental Protection and Agriculture of Georgia.
