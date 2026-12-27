import 'server-only';
import { cloudStorage } from './cloudflare';
import { poolAcquireStatement } from './llm-pool-sql';

export const poolProviders = {
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'meta-llama/llama-3.1-8b-instruct' },
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
} as const;
export type PoolProvider = keyof typeof poolProviders;

export interface PoolKey {
  id: string;
  provider: PoolProvider;
  encrypted_key: string;
  model: string;
  label: string | null;
  is_active: number;
  priority: number;
  daily_token_limit: number;
  usage_day: string;
  tokens_today: number;
  requests_today: number;
  cooldown_until_ms: number;
}

export function isPoolProvider(value: unknown): value is PoolProvider {
  return value === 'openrouter' || value === 'openai';
}

function db() {
  const cloud = cloudStorage();
  if (!cloud) throw new Error('Cloudflare key storage is unavailable.');
  return cloud.DB;
}

async function encryptionKey() {
  const secret = process.env.HYRED_LLM_KEY_SECRET;
  if (!secret || secret.length < 32) throw new Error('Key storage is not configured.');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function encode(bytes: Uint8Array) {
  let result = '';
  for (const byte of bytes) result += String.fromCharCode(byte);
  return btoa(result);
}
function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
async function encrypt(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(), new TextEncoder().encode(value));
  return encode(iv) + '.' + encode(new Uint8Array(data));
}
async function decrypt(value: string) {
  const [iv, data] = value.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, await encryptionKey(), decode(data));
  return new TextDecoder().decode(plain);
}

export async function addPoolKey(provider: PoolProvider, key: string, label: string | null, limit: number) {
  const fingerprint = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(provider + ':' + key))));
  const encrypted = await encrypt(key);
  const id = crypto.randomUUID();
  await db().prepare('INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,label,model,daily_token_limit,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(id, provider, fingerprint, encrypted, label, poolProviders[provider].model, limit, new Date().toISOString()).run();
  return id;
}

export async function listPoolKeys() {
  const today = new Date().toISOString().slice(0, 10);
  const rows = (await db().prepare('SELECT * FROM llm_pool_keys ORDER BY provider,priority,created_at').all<PoolKey & { created_at: string }>()).results;
  return rows.map((row) => ({
    id: row.id, provider: row.provider, label: row.label, model: row.model,
    api_key_masked: '••••••••', base_url: null, is_active: !!row.is_active,
    priority: row.priority, daily_token_limit: row.daily_token_limit,
    tokens_used_today: row.usage_day === today ? row.tokens_today : 0,
    requests_today: row.usage_day === today ? row.requests_today : 0,
    last_reset_at: today, created_at: row.created_at, cooldown_until_ms: row.cooldown_until_ms,
  }));
}

export async function changePoolKey(id: string, active: boolean) {
  return (await db().prepare('UPDATE llm_pool_keys SET is_active=?,cooldown_until_ms=0 WHERE id=?')
    .bind(active ? 1 : 0, id).run()).meta.changes > 0;
}
export async function removePoolKey(id: string) {
  return (await db().prepare('DELETE FROM llm_pool_keys WHERE id=?').bind(id).run()).meta.changes > 0;
}

export async function resetPoolCounters(provider: string) {
  const filter = provider === 'all' ? '' : ' WHERE provider=?';
  const statement = db().prepare('UPDATE llm_pool_keys SET tokens_today=0,requests_today=0' + filter);
  return (await (provider === 'all' ? statement : statement.bind(provider)).run()).meta.changes;
}

export async function poolActivity(limit: number) {
  const rows = (await db().prepare(
    'SELECT e.*,k.label,k.model FROM llm_pool_events e LEFT JOIN llm_pool_keys k ON k.id=e.key_id ORDER BY e.created_at DESC LIMIT ?'
  ).bind(Math.max(1, Math.min(100, limit))).all<{
    id: string; created_at: string; provider: string; key_id: string; label: string | null;
    model: string | null; operation: string; tokens: number; status: string; duration_ms: number;
  }>()).results;
  return rows.map((r) => ({
    id: r.id, createdAt: r.created_at, provider: r.provider, keyId: r.key_id,
    keyLabel: r.label ?? r.key_id.slice(0, 8), model: r.model, operation: r.operation,
    tokensIn: r.tokens, tokensOut: 0, durationMs: r.duration_ms,
    status: r.status === '429' ? 'rate_limited' : r.status, errorMessage: null,
  }));
}

export async function poolUsage(days: number) {
  const since = new Date(Date.now() - Math.max(1, Math.min(90, days)) * 86400000).toISOString();
  const rows = (await db().prepare(
    'SELECT provider,status,substr(created_at,1,10) AS day,SUM(tokens) AS tokens,COUNT(*) AS requests FROM llm_pool_events WHERE created_at>=? GROUP BY provider,status,day'
  ).bind(since).all<{provider: string; status: string; day: string; tokens: number; requests: number}>()).results;
  const byProvider: Record<string, {totalTokens: number; totalRequests: number; errors: number; rateLimited: number}> = {};
  const daily: Record<string, {date: string; tokens: number; requests: number}> = {};
  let totalTokens = 0, totalRequests = 0;
  for (const r of rows) {
    const p = byProvider[r.provider] ??= {totalTokens: 0, totalRequests: 0, errors: 0, rateLimited: 0};
    p.totalTokens += r.tokens; p.totalRequests += r.requests;
    if (r.status !== 'success') p.errors += r.requests;
    if (r.status === '429') p.rateLimited += r.requests;
    const d = daily[r.day] ??= {date: r.day, tokens: 0, requests: 0};
    d.tokens += r.tokens; d.requests += r.requests;
    totalTokens += r.tokens; totalRequests += r.requests;
  }
  return {byProvider, totalTokens, totalRequests, byKey: [], dailyBreakdown: Object.values(daily).sort((a,b) => a.date.localeCompare(b.date))};
}

type Completion = { choices?: Array<{ message?: { content?: string }; finish_reason?: string }>; usage?: { total_tokens?: number } };
type ModelResult = { status: 200; content: string; tokens: number } | { status: number; retry: number };
async function requestModel(provider: PoolProvider, key: string, model: string, system: string, user: string,
  temperature: number, json: boolean, maxTokens: number, timeout: number): Promise<ModelResult> {
  const response = await fetch(poolProviders[provider].url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({ model, temperature, max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (!response.ok) {
    const retry = Number(response.headers.get('retry-after'));
    return { status: response.status, retry: Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : 60 };
  }
  const result = await response.json() as Completion;
  const choice = result.choices?.[0];
  const content = choice?.message?.content?.trim();
  if (!content || choice?.finish_reason === 'length' || choice?.finish_reason === 'error') return { status: 502, retry: 30 };
  return { status: 200, content, tokens: result.usage?.total_tokens ?? 0 };
}

// Testing is explicit and uses a small synthetic prompt without user documents.
export async function testPoolKey(id: string) {
  const row = await db().prepare('SELECT * FROM llm_pool_keys WHERE id=?').bind(id).first<PoolKey>();
  if (!row) return false;
  try {
    const result = await requestModel(row.provider, await decrypt(row.encrypted_key), row.model,
      'Reply briefly.', 'Reply with OK.', 0, false, 16, 12000);
    if (!('content' in result)) return false;
    await changePoolKey(id, true);
    return true;
  } catch { return false; }
}

async function acquire(provider: PoolProvider, excluded: string[], now: number) {
  const {sql, values} = poolAcquireStatement(provider, excluded, now);
  return db().prepare(sql).bind(...values).first<PoolKey>();
}

async function record(id: string, provider: PoolProvider, operation: string, status: string, tokens: number, duration: number, cooldown: number) {
  const database = db();
  if (!id.startsWith('env:')) {
    await database.prepare('UPDATE llm_pool_keys SET tokens_today=tokens_today+?,cooldown_until_ms=MAX(cooldown_until_ms,?) WHERE id=?')
      .bind(tokens, cooldown, id).run();
  }
  await database.prepare('INSERT INTO llm_pool_events(id,key_id,provider,operation,status,tokens,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), id, provider, operation.slice(0, 80), status, tokens, duration, new Date().toISOString()).run();
}

async function checkRate(bucket: string, limit: number) {
  const window = Math.floor(Date.now() / 60000);
  const row = await db().prepare(
    'INSERT INTO llm_pool_rate(bucket,window,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET ' +
    'count=CASE WHEN window=excluded.window THEN count+1 ELSE 1 END,window=excluded.window ' +
    'WHERE window<>excluded.window OR count<? RETURNING count'
  ).bind(bucket, window, limit).first();
  if (!row) throw new Error('AI request rate limit exceeded.');
}

export async function cloudflareChat(system: string, user: string, temperature: number, json: boolean,
  operation: string, maxTokens = 4096, timeoutMs = 12000, profileId?: string): Promise<string> {
  await checkRate('global', 600);
  if (profileId) await checkRate('user:' + profileId, 120);
  const deadline = Date.now() + timeoutMs * 2;
  const excluded: string[] = [];
  let attempts = 0;
  for (const provider of ['openrouter', 'openai'] as const) {
    while (attempts < 4 && Date.now() < deadline) {
      const row = await acquire(provider, excluded, Date.now());
      if (!row) break;
      excluded.push(row.id);
      attempts++;
      const start = Date.now();
      let status = 503, tokens = 0, cooldown = 0, content: string | undefined;
      try {
        const result = await requestModel(provider, await decrypt(row.encrypted_key), row.model, system, user,
          temperature, json, maxTokens, Math.max(1, Math.min(timeoutMs, deadline - Date.now())));
        status = result.status;
        if ('content' in result) { content = result.content; tokens = result.tokens; }
        else if (status === 429 || status >= 500) cooldown = Date.now() + result.retry * 1000;
        else if (status === 401 || status === 403) cooldown = Date.now() + 3600000;
      } catch { cooldown = Date.now() + 30000; }
      await record(row.id, provider, operation, status === 200 ? 'success' : String(status), tokens, Date.now() - start, cooldown);
      if (content) return content;
      // Reserve a chance for the paid fallback when the primary pool is large.
      if (provider === 'openrouter' && attempts >= 3) break;
    }
    // Environment keys are used only when no managed keys exist for this provider.
    const exists = await db().prepare('SELECT id FROM llm_pool_keys WHERE provider=? LIMIT 1').bind(provider).first();
    const envKey = provider === 'openrouter' ? process.env.OPENROUTER_API_KEY : process.env.OPENAI_API_KEY;
    if (!exists && envKey && attempts < 4 && Date.now() < deadline) {
      attempts++;
      const start = Date.now();
      try {
        const result = await requestModel(provider, envKey, poolProviders[provider].model, system, user,
          temperature, json, maxTokens, Math.max(1, Math.min(timeoutMs, deadline - Date.now())));
        await record('env:' + provider, provider, operation, result.status === 200 ? 'success' : String(result.status),
          'tokens' in result ? result.tokens : 0, Date.now() - start, 0);
        if ('content' in result && result.content) return result.content;
      } catch { /* Try the next provider within the request deadline. */ }
    }
  }
  throw new Error('AI providers are unavailable or no Hyred AI key is configured.');
}

export async function cloudflareEmbed(input: string, operation: string, profileId?: string): Promise<number[]> {
  await checkRate('global', 600);
  if (profileId) await checkRate('user:' + profileId, 120);
  const excluded: string[] = [];
  const deadline = Date.now() + 24000;
  let attempts = 0;
  for (const provider of ['openrouter', 'openai'] as const) {
    while (attempts < 4 && Date.now() < deadline) {
      const row = await acquire(provider, excluded, Date.now());
      if (!row) break;
      excluded.push(row.id);
      attempts++;
      const start = Date.now();
      let vector: number[] | undefined, tokens = 0, status = 503, cooldown = 0;
      try {
        const result = await requestEmbedding(provider, await decrypt(row.encrypted_key), input, deadline);
        status = result.status;
        vector = result.vector;
        tokens = result.tokens;
        if (status === 429 || status >= 500) cooldown = Date.now() + result.retry * 1000;
        else if (status === 401 || status === 403) cooldown = Date.now() + 3600000;
      } catch { cooldown = Date.now() + 30000; }
      await record(row.id, provider, operation, status === 200 ? 'success' : String(status), tokens, Date.now() - start, cooldown);
      if (vector) return vector;
      if (provider === 'openrouter' && attempts >= 3) break;
    }
    const exists = await db().prepare('SELECT id FROM llm_pool_keys WHERE provider=? LIMIT 1').bind(provider).first();
    const key = provider === 'openrouter' ? process.env.OPENROUTER_API_KEY : process.env.OPENAI_API_KEY;
    if (!exists && key && attempts < 4 && Date.now() < deadline) {
      attempts++;
      const start = Date.now();
      try {
        const result = await requestEmbedding(provider, key, input, deadline);
        await record('env:' + provider, provider, operation, result.status === 200 ? 'success' : String(result.status),
          result.tokens, Date.now() - start, 0);
        if (result.vector) return result.vector;
      } catch { /* Continue to the next provider. */ }
    }
  }
  throw new Error('Embedding providers are unavailable or no Hyred AI key is configured.');
}

async function requestEmbedding(provider: PoolProvider, key: string, input: string, deadline: number):
  Promise<{status: number; retry: number; tokens: number; vector?: number[]}> {
  const url = provider === 'openrouter' ? 'https://openrouter.ai/api/v1/embeddings' : 'https://api.openai.com/v1/embeddings';
  const model = provider === 'openrouter' ? 'openai/text-embedding-3-small' : 'text-embedding-3-small';
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Math.max(1, Math.min(12000, deadline - Date.now()))),
    headers: {authorization:'Bearer ' + key, 'content-type':'application/json'},
    body: JSON.stringify({model, input:input.slice(0, 8000)}),
  });
  const retry = Number(response.headers.get('retry-after'));
  const failure = {status:response.status, retry:Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : 60, tokens:0};
  if (!response.ok) return failure;
  const result = await response.json() as {data?: Array<{embedding?: number[]}>; usage?: {total_tokens?: number}};
  const vector = result.data?.[0]?.embedding;
  if (!vector || vector.length !== 1536 || !vector.every(Number.isFinite)) return {...failure, status:502};
  return {...failure, status:200, tokens:result.usage?.total_tokens ?? 0, vector};
}
