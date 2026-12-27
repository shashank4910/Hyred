CREATE TABLE IF NOT EXISTS llm_pool_keys (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('openrouter','openai')),
  fingerprint TEXT NOT NULL UNIQUE,
  encrypted_key TEXT NOT NULL,
  label TEXT,
  model TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 0,
  daily_token_limit INTEGER NOT NULL DEFAULT 1000000,
  usage_day TEXT NOT NULL DEFAULT '',
  tokens_today INTEGER NOT NULL DEFAULT 0,
  requests_today INTEGER NOT NULL DEFAULT 0,
  last_used_ms INTEGER NOT NULL DEFAULT 0,
  cooldown_until_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS llm_pool_route ON llm_pool_keys(provider,is_active,cooldown_until_ms,last_used_ms);
CREATE TABLE IF NOT EXISTS llm_pool_events (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS llm_pool_events_time ON llm_pool_events(created_at,key_id);
CREATE TABLE IF NOT EXISTS llm_pool_rate (
  bucket TEXT PRIMARY KEY,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL
);
