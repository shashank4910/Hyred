-- Restore the imported providers with models available on their upstream APIs.
-- Leave separately configured keys and their settings unchanged.
UPDATE llm_pool_keys SET model='agnes-3.0-flash',is_active=1,cooldown_until_ms=0
WHERE label='Master import' AND provider='agnes';
UPDATE llm_pool_keys SET model='thinkingmachines/inkling-2-mini',is_active=1,cooldown_until_ms=0
WHERE label='Master import' AND provider='nvidia';
