-- Ranked runs are committed turn by turn. The server keeps a per-run secret that
-- derives the run's hidden randomness, plus the state after the last commit.
ALTER TABLE runs ADD COLUMN secret TEXT;
ALTER TABLE runs ADD COLUMN state JSONB;
ALTER TABLE runs ADD COLUMN last_action_at TIMESTAMPTZ;

-- Starting a new Free Run abandons the old one.
ALTER TABLE runs DROP CONSTRAINT runs_status_check;
ALTER TABLE runs ADD CONSTRAINT runs_status_check CHECK (status IN ('active', 'verified', 'rejected', 'abandoned'));
CREATE INDEX runs_player_active ON runs (player_id) WHERE status = 'active';

-- Expired nonces are swept on issue.
CREATE INDEX siwe_nonces_expires ON siwe_nonces (expires_at);
