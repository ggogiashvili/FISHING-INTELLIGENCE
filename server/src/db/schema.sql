-- Portable SQL (SQLite now; maps 1:1 to PostgreSQL + TimescaleDB hypertables later).
-- All timestamps are ISO-8601 UTC strings.

CREATE TABLE IF NOT EXISTS locations (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  name_ka       TEXT,
  water_type    TEXT NOT NULL,          -- river | lake | reservoir | pond | mountain_lake
  water_body    TEXT,                   -- e.g. "Mtkvari", "Paravani"
  region        TEXT NOT NULL,
  lat           REAL NOT NULL,
  lon           REAL NOT NULL,
  elevation_m   REAL,
  access        TEXT NOT NULL DEFAULT '{}',   -- JSON: road, parking, walk_min, difficulty
  facilities    TEXT NOT NULL DEFAULT '[]',   -- JSON array
  boat_launch   INTEGER NOT NULL DEFAULT 0,
  popularity    REAL NOT NULL DEFAULT 0.5,    -- 0..1, drives fishing-pressure factor
  safety        TEXT,
  coord_verified INTEGER NOT NULL DEFAULT 0,
  source        TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS location_species (
  location_id   TEXT NOT NULL REFERENCES locations(id),
  species_id    TEXT NOT NULL,
  abundance     REAL NOT NULL,          -- 0..1 relative
  evidence      TEXT NOT NULL,          -- verified | literature | community | assumed
  PRIMARY KEY (location_id, species_id)
);

CREATE TABLE IF NOT EXISTS sources (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  domain                TEXT NOT NULL,  -- weather | hydrology | astronomy | archive
  url                   TEXT,
  license               TEXT,
  last_attempt_at       TEXT,
  last_success_at       TEXT,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  status                TEXT NOT NULL DEFAULT 'unknown'  -- ok | degraded | down | unknown
);

-- Latest known hourly weather per location. kind: analysis (past hours) | forecast
CREATE TABLE IF NOT EXISTS weather_hourly (
  location_id   TEXT NOT NULL,
  ts            TEXT NOT NULL,
  kind          TEXT NOT NULL,
  temp_c        REAL, humidity REAL, pressure_hpa REAL, cloud_pct REAL,
  precip_mm     REAL, wind_ms REAL, wind_dir REAL, gust_ms REAL, weather_code INTEGER,
  source_id     TEXT NOT NULL,
  retrieved_at  TEXT NOT NULL,
  quality       TEXT NOT NULL DEFAULT 'ok',
  PRIMARY KEY (location_id, ts)
);

CREATE TABLE IF NOT EXISTS hydro_daily (
  location_id   TEXT NOT NULL,
  date          TEXT NOT NULL,
  discharge_m3s REAL,
  kind          TEXT NOT NULL,          -- reanalysis | forecast
  source_id     TEXT NOT NULL,
  retrieved_at  TEXT NOT NULL,
  quality       TEXT NOT NULL DEFAULT 'ok',
  PRIMARY KEY (location_id, date)
);

-- Latest prediction per location & target hour (overwritten each run).
CREATE TABLE IF NOT EXISTS predictions (
  location_id   TEXT NOT NULL,
  ts            TEXT NOT NULL,
  computed_at   TEXT NOT NULL,
  model_version TEXT NOT NULL,
  score         REAL NOT NULL,
  confidence    REAL NOT NULL,
  water_temp_c  REAL,
  detail        TEXT NOT NULL,          -- JSON: species scores, factors
  PRIMARY KEY (location_id, ts)
);

-- Immutable history of nowcasts, for accuracy evaluation and analytics.
CREATE TABLE IF NOT EXISTS prediction_snapshots (
  location_id   TEXT NOT NULL,
  ts            TEXT NOT NULL,
  model_version TEXT NOT NULL,
  score         REAL NOT NULL,
  confidence    REAL NOT NULL,
  top_species   TEXT,
  PRIMARY KEY (location_id, ts, model_version)
);

-- Daily aggregates. kind: hindcast (ERA5 reanalysis) | forecast | nowcast
CREATE TABLE IF NOT EXISTS daily_scores (
  location_id   TEXT NOT NULL,
  date          TEXT NOT NULL,
  kind          TEXT NOT NULL,
  model_version TEXT NOT NULL,
  best_score    REAL NOT NULL,
  mean_score    REAL NOT NULL,
  best_hour     INTEGER,
  temp_mean_c   REAL,
  precip_mm     REAL,
  species       TEXT NOT NULL,          -- JSON {species_id: best score}
  PRIMARY KEY (location_id, date, kind)
);

CREATE TABLE IF NOT EXISTS catch_reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id   TEXT NOT NULL,
  fished_at     TEXT NOT NULL,
  duration_min  INTEGER,
  caught        INTEGER NOT NULL,       -- 0/1
  species_id    TEXT,
  count         INTEGER,
  technique     TEXT,
  bait          TEXT,
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',   -- pending | verified | rejected
  score_at_time REAL,
  model_version TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_versions (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL,
  description   TEXT,
  calibration   TEXT                    -- JSON {a, b, n, brier} or NULL
);

CREATE TABLE IF NOT EXISTS job_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  job           TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  status        TEXT NOT NULL,
  detail        TEXT
);

CREATE TABLE IF NOT EXISTS http_cache (
  key           TEXT PRIMARY KEY,
  fetched_at    TEXT NOT NULL,
  expires_at    TEXT,
  last_modified TEXT,
  body          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pred_ts ON predictions(ts);
CREATE INDEX IF NOT EXISTS idx_daily_loc ON daily_scores(location_id, kind, date);
CREATE INDEX IF NOT EXISTS idx_reports_loc ON catch_reports(location_id, fished_at);
