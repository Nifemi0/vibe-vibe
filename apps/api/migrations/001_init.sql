-- Players are identified by wallet address (lowercase hex).
CREATE TABLE players (
  id            BIGSERIAL PRIMARY KEY,
  address       TEXT NOT NULL UNIQUE CHECK (address ~ '^0x[0-9a-f]{40}$'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

-- One-time nonces for Sign-In with Ethereum.
CREATE TABLE siwe_nonces (
  nonce      TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);

-- The daily Market Seed. Snapshot, modifiers and nonce are public once published.
CREATE TABLE daily_seeds (
  date       DATE PRIMARY KEY,
  seed       TEXT NOT NULL,
  nonce      TEXT NOT NULL,
  snapshot   JSONB NOT NULL,
  modifiers  JSONB NOT NULL,
  source     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE TABLE runs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id      BIGINT NOT NULL REFERENCES players(id),
  mode           TEXT NOT NULL CHECK (mode IN ('free', 'daily')),
  daily_date     DATE REFERENCES daily_seeds(date),
  config         JSONB NOT NULL,
  rules_version  TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'verified', 'rejected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at   TIMESTAMPTZ,
  actions        JSONB,
  action_count   INTEGER,
  outcome        TEXT CHECK (outcome IN ('victory', 'gameover')),
  score          INTEGER,
  floors_cleared INTEGER,
  result         JSONB,
  checksum       TEXT,
  reject_reason  TEXT,
  CHECK ((mode = 'daily') = (daily_date IS NOT NULL))
);

-- One ranked attempt per player per day.
CREATE UNIQUE INDEX runs_one_daily_per_player ON runs (player_id, daily_date) WHERE mode = 'daily';
CREATE INDEX runs_daily_leaderboard ON runs (daily_date, score DESC, submitted_at ASC)
  WHERE mode = 'daily' AND status = 'verified';
CREATE INDEX runs_player_submitted ON runs (player_id, submitted_at);

-- Off-chain VIBE points. Append-only; balance is the sum. Spends are negative rows.
CREATE TABLE vibe_ledger (
  id              BIGSERIAL PRIMARY KEY,
  player_id       BIGINT NOT NULL REFERENCES players(id),
  amount          INTEGER NOT NULL CHECK (amount <> 0),
  reason          TEXT NOT NULL,
  ref             TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX vibe_ledger_player ON vibe_ledger (player_id, created_at);
