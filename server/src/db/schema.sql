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

-- ── Phase 2: accounts, favorites, alerts, moderation, OSM ─────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',   -- user | trusted | moderator | admin
  lang          TEXT NOT NULL DEFAULT 'ka',
  created_at    TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id   TEXT NOT NULL REFERENCES locations(id),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (user_id, location_id)
);

CREATE TABLE IF NOT EXISTS alert_rules (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id   TEXT NOT NULL REFERENCES locations(id),
  species_id    TEXT,
  min_score     INTEGER NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  last_fired_at TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT,
  location_id   TEXT,
  target_ts     TEXT,
  created_at    TEXT NOT NULL,
  read_at       TEXT
);

-- OpenStreetMap features (ODbL). kind: slipway | fishing_spot | protected_area
CREATE TABLE IF NOT EXISTS osm_features (
  id            TEXT PRIMARY KEY,          -- e.g. "way/123"
  kind          TEXT NOT NULL,
  name          TEXT,
  name_en       TEXT,
  lat           REAL NOT NULL,
  lon           REAL NOT NULL,
  tags          TEXT NOT NULL,
  geometry      TEXT,                      -- simplified GeoJSON geometry for areas
  imported_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alerts_loc ON alert_rules(location_id, active);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_osm_kind ON osm_features(kind);

-- ── Phase 3: AI assistant usage log (tokens per turn, for cost monitoring and rate limits) ──
CREATE TABLE IF NOT EXISTS assistant_usage (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id    TEXT NOT NULL,
  owner              TEXT NOT NULL,
  model              TEXT NOT NULL,
  input_tokens       INTEGER NOT NULL,
  output_tokens      INTEGER NOT NULL,
  cache_read_tokens  INTEGER NOT NULL,
  cache_write_tokens INTEGER NOT NULL,
  rounds             INTEGER NOT NULL,
  stop               TEXT,
  created_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_owner ON assistant_usage(owner, created_at);
