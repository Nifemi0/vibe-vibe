-- Season Points (SP). Append-only like vibe_ledger; a player's season total is the sum.
-- Each run, daily placement or other award is written once (idempotency_key).
CREATE TABLE season_points (
  id              BIGSERIAL PRIMARY KEY,
  season          INTEGER NOT NULL CHECK (season > 0),
  player_id       BIGINT NOT NULL REFERENCES players(id),
  amount          INTEGER NOT NULL CHECK (amount > 0),
  reason          TEXT NOT NULL,
  ref             TEXT,
  detail          JSONB,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX season_points_board ON season_points (season, player_id);

-- Cosmetics a player has earned on the server (season tiers, event goals, season finish).
-- Starter and stat-based cosmetics stay client-side; these can't be faked from the browser.
CREATE TABLE locker_items (
  player_id  BIGINT NOT NULL REFERENCES players(id),
  item_id    TEXT NOT NULL CHECK (item_id ~ '^[a-z0-9_]{1,48}$'),
  source     TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, item_id)
);

-- Final standings of a finished season (frozen at settlement).
CREATE TABLE season_settlements (
  season     INTEGER PRIMARY KEY,
  players    INTEGER NOT NULL,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE season_results (
  season    INTEGER NOT NULL REFERENCES season_settlements(season),
  player_id BIGINT NOT NULL REFERENCES players(id),
  rank      INTEGER NOT NULL,
  points    INTEGER NOT NULL,
  tier      TEXT NOT NULL,
  PRIMARY KEY (season, player_id)
);
CREATE INDEX season_results_rank ON season_results (season, rank);
