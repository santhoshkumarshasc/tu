-- Tamil Ulagam SMP PostgreSQL Schema & Migration Reference
-- Matches the exact runtime contract implemented in src/server/tuPluginStore.ts
-- for deployments migrating from resilient JSON storage to PostgreSQL.

CREATE TABLE IF NOT EXISTS tu_ranks (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  price           NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  currency        TEXT NOT NULL DEFAULT 'INR',
  perks           JSONB NOT NULL DEFAULT '[]'::jsonb,
  icon            TEXT NOT NULL CHECK (icon IN ('tu:rank_1', 'tu:rank_2', 'tu:rank_3')),
  luckperms_group TEXT NOT NULL,
  prefix          TEXT NOT NULL DEFAULT '',
  sort_order      INTEGER NOT NULL DEFAULT 10,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  deleted         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tu_ranks_sort
  ON tu_ranks (deleted, active, sort_order);

CREATE TABLE IF NOT EXISTS tu_orders (
  id                   TEXT PRIMARY KEY,
  minecraft_uuid       TEXT NOT NULL,
  username             TEXT NOT NULL,
  rank_id              TEXT NOT NULL REFERENCES tu_ranks(id),
  luckperms_group      TEXT NOT NULL,
  amount               NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency             TEXT NOT NULL DEFAULT 'INR',
  status               TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'delivered', 'failed', 'revoked')),
  provider_ref         TEXT,
  webhook_events       JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_count        INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  last_failure_reason  TEXT,
  delivered_at         TIMESTAMPTZ,
  revoked_at           TIMESTAMPTZ,
  revoked_confirmed_at TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tu_orders_plugin_queue
  ON tu_orders (status, delivered_at, revoked_confirmed_at, created_at);

CREATE INDEX IF NOT EXISTS idx_tu_orders_username
  ON tu_orders (LOWER(username));

CREATE TABLE IF NOT EXISTS tu_live_snapshots (
  id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sent_at     TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  online      INTEGER NOT NULL CHECK (online >= 0),
  max_players INTEGER NOT NULL CHECK (max_players >= 0),
  tps         NUMERIC(5, 2),
  top3        JSONB NOT NULL DEFAULT '[]'::jsonb,
  supporters  JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS tu_player_cards (
  uuid           TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  id             TEXT NOT NULL UNIQUE,
  rank           TEXT NOT NULL,
  joined         TEXT NOT NULL,
  playtime       TEXT NOT NULL,
  discord_linked BOOLEAN NOT NULL DEFAULT FALSE,
  supporter      BOOLEAN NOT NULL DEFAULT FALSE,
  stats          JSONB NOT NULL DEFAULT '{}'::jsonb,
  stats_hidden   BOOLEAN NOT NULL DEFAULT FALSE,
  profile_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  revoked        BOOLEAN NOT NULL DEFAULT FALSE,
  warps          JSONB NOT NULL DEFAULT '[]'::jsonb,
  social         JSONB NOT NULL DEFAULT '[]'::jsonb,
  code_hash      TEXT, -- HMAC-SHA256(TU_ID_CODE_PEPPER, code) ONLY
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tu_player_cards_name
  ON tu_player_cards (LOWER(name));

CREATE INDEX IF NOT EXISTS idx_tu_player_cards_card_id
  ON tu_player_cards (LOWER(id));

CREATE TABLE IF NOT EXISTS tu_used_nonces (
  nonce      TEXT PRIMARY KEY,
  seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tu_used_nonces_seen_at
  ON tu_used_nonces (seen_at);

CREATE TABLE IF NOT EXISTS tu_admin_audit_logs (
  id          TEXT PRIMARY KEY,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('rank', 'order', 'auth', 'webhook')),
  target_id   TEXT NOT NULL,
  detail      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tu_audit_created_at
  ON tu_admin_audit_logs (created_at DESC);
