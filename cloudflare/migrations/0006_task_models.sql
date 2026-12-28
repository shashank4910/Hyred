-- Promote the audited master entries using their existing encrypted values.
INSERT OR IGNORE INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,label,model,created_at)
SELECT lower(hex(randomblob(16))),platform,fingerprint,encrypted_key,'Master import',
  CASE platform WHEN 'cohere' THEN 'command-a-03-2025' ELSE 'glm-5.3-flash-free' END,created_at
FROM llm_master_keys WHERE platform IN ('cohere','nara');
UPDATE llm_master_keys SET pool_id=(SELECT id FROM llm_pool_keys k WHERE k.fingerprint=llm_master_keys.fingerprint)
WHERE platform IN ('cohere','nara');
UPDATE llm_pool_keys SET is_active=0 WHERE label='Master import'
  AND provider NOT IN ('groq','routeway','cloudflare','cohere','freemodel','bazaarlink','nara','openrouter');
UPDATE llm_pool_keys SET model='@cf/meta/llama-3.3-70b-instruct-fp8-fast',is_active=1,cooldown_until_ms=0
WHERE label='Master import' AND provider='cloudflare';
UPDATE llm_pool_keys SET model='qwen/qwen3.7-flash:free',is_active=1,cooldown_until_ms=0
WHERE label='Master import' AND provider='bazaarlink';
UPDATE llm_pool_keys SET is_active=1,cooldown_until_ms=0
WHERE label='Master import' AND provider IN ('cohere','nara','groq','routeway','freemodel');
