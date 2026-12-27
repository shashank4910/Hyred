CREATE INDEX IF NOT EXISTS llm_pool_events_health ON llm_pool_events(key_id,status,created_at,operation);
