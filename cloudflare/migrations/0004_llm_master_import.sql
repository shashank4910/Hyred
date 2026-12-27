-- Expand the provider list while preserving existing encrypted keys and counters.
ALTER TABLE llm_pool_keys RENAME TO llm_pool_keys_old;
DROP INDEX IF EXISTS llm_pool_route;
CREATE TABLE llm_pool_keys (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, fingerprint TEXT NOT NULL UNIQUE,
  encrypted_key TEXT NOT NULL, label TEXT, model TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0, priority INTEGER NOT NULL DEFAULT 0,
  daily_token_limit INTEGER NOT NULL DEFAULT 1000000, usage_day TEXT NOT NULL DEFAULT '',
  tokens_today INTEGER NOT NULL DEFAULT 0, requests_today INTEGER NOT NULL DEFAULT 0,
  last_used_ms INTEGER NOT NULL DEFAULT 0, cooldown_until_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
INSERT INTO llm_pool_keys SELECT * FROM llm_pool_keys_old;
DROP TABLE llm_pool_keys_old;
CREATE INDEX llm_pool_route ON llm_pool_keys(provider,is_active,cooldown_until_ms,last_used_ms);
CREATE TABLE llm_master_keys (
  fingerprint TEXT PRIMARY KEY, platform TEXT NOT NULL, encrypted_key TEXT NOT NULL,
  pool_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX llm_master_platform ON llm_master_keys(platform);
