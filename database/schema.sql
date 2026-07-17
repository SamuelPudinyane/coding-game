CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY,
  display_name VARCHAR(80) NOT NULL DEFAULT 'Explorer',
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  unlocked_mission INTEGER NOT NULL DEFAULT 1 CHECK (unlocked_mission >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS missions (
  id INTEGER PRIMARY KEY CHECK (id >= 1),
  title VARCHAR(100) NOT NULL,
  concept VARCHAR(50) NOT NULL,
  recommended_blocks SMALLINT NOT NULL,
  target_seconds INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mission_completions (
  id BIGSERIAL PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mission_id INTEGER NOT NULL REFERENCES missions(id),
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  blocks_used SMALLINT NOT NULL CHECK (blocks_used > 0),
  elapsed_seconds NUMERIC(10,2) NOT NULL CHECK (elapsed_seconds >= 0),
  program JSONB NOT NULL,
  logic_score INTEGER NOT NULL CHECK (logic_score BETWEEN 0 AND 100),
  efficiency_score INTEGER NOT NULL CHECK (efficiency_score BETWEEN 0 AND 100),
  time_score INTEGER NOT NULL CHECK (time_score BETWEEN 0 AND 100),
  points_awarded INTEGER NOT NULL CHECK (points_awarded >= 0),
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 3),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS completion_player_mission_idx ON mission_completions(player_id, mission_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS mission_attempts (
  id BIGSERIAL PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mission_id INTEGER NOT NULL REFERENCES missions(id),
  attempt_number INTEGER NOT NULL,
  result VARCHAR(20) NOT NULL CHECK (result IN ('started','failed','completed')),
  failure_reason TEXT,
  blocks_used SMALLINT NOT NULL DEFAULT 0,
  elapsed_seconds NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade databases created by the original twenty-stage version.
ALTER TABLE players DROP CONSTRAINT IF EXISTS players_unlocked_mission_check;
ALTER TABLE players ADD CONSTRAINT players_unlocked_mission_check CHECK (unlocked_mission >= 1);
ALTER TABLE missions DROP CONSTRAINT IF EXISTS missions_id_check;
ALTER TABLE missions ADD CONSTRAINT missions_id_check CHECK (id >= 1);

CREATE TABLE IF NOT EXISTS social_accounts (
  provider VARCHAR(20) NOT NULL,
  provider_user_id VARCHAR(255) NOT NULL,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  email VARCHAR(320),
  PRIMARY KEY (provider, provider_user_id)
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  provider VARCHAR(20) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);
