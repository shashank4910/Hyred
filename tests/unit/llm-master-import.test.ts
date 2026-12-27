import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { canRouteImportedKey, freePoolProviders, providerRequest } from '../../lib/llm-provider-registry';
import { poolAcquireStatement } from '../../lib/llm-pool-sql';

test('master migration preserves existing keys and rotates across approved providers', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('cloudflare/migrations/0003_llm_pool.sql','utf8'));
  db.exec("INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,model,is_active,created_at) VALUES('old','openrouter','old','cipher','model',1,'today')");
  db.exec(readFileSync('cloudflare/migrations/0004_llm_master_import.sql','utf8'));
  db.exec("INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,model,is_active,created_at) VALUES('new','groq','new','cipher','model',1,'today')");
  const now = Date.now();
  const take = () => {
    const {sql,values} = poolAcquireStatement(freePoolProviders, [], now);
    return (db.prepare(sql).get(...values) as {id:string}).id;
  };
  assert.notEqual(take(), take());
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM llm_pool_keys').get()?.n, 2);
  db.close();
});

test('import never routes custom destinations or malformed Cloudflare credentials', () => {
  assert.equal(canRouteImportedKey('custom', 'example-key-123456'), false);
  assert.equal(canRouteImportedKey('openai', 'example-key-123456'), false);
  assert.equal(canRouteImportedKey('cloudflare', 'missing-account'), false);
  const key = 'a'.repeat(32) + ':example-token';
  assert.equal(canRouteImportedKey('cloudflare', key), true);
  assert.equal(providerRequest('cloudflare',key).token, 'example-token');
  assert.equal(new URL(providerRequest('groq','example-token').url).hostname,'api.groq.com');
});
