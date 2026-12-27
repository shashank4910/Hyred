export function poolAcquireStatement(provider: string | string[], excluded: string[], now: number, ignoreCooldown = false) {
  const day = new Date(now).toISOString().slice(0, 10);
  const providers = Array.isArray(provider) ? provider : [provider];
  if (!providers.length) throw new Error('At least one provider is required.');
  const exclusion = excluded.length ? ' AND id NOT IN (' + excluded.map(() => '?').join(',') + ')' : '';
  const sql =
    'UPDATE llm_pool_keys SET last_used_ms=?, requests_today=CASE WHEN usage_day=? THEN requests_today+1 ELSE 1 END, ' +
    'tokens_today=CASE WHEN usage_day=? THEN tokens_today ELSE 0 END, usage_day=? WHERE id=(' +
    'SELECT id FROM llm_pool_keys WHERE provider IN (' + providers.map(() => '?').join(',') + ') AND is_active=1 AND (?=1 OR cooldown_until_ms<=?) ' +
    'AND (usage_day<>? OR daily_token_limit<=0 OR tokens_today<daily_token_limit)' + exclusion +
    " ORDER BY CASE WHEN EXISTS (SELECT 1 FROM llm_pool_events e WHERE e.key_id=llm_pool_keys.id " +
    "AND e.status='success' AND e.operation<>'key-test' AND e.created_at>=?) THEN 0 ELSE 1 END, " +
    'last_used_ms,priority,id LIMIT 1) RETURNING *';
  const recent = new Date(now - 86400000).toISOString();
  return {sql, values:[now, day, day, day, ...providers, ignoreCooldown ? 1 : 0, now, day, ...excluded, recent]};
}
