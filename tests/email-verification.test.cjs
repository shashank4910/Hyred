// Run with Node 22+ and: node --conditions=react-server --require tsx/cjs --test tests/email-verification.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { beginEmailVerification, finishEmailVerification } = require('../lib/email-verification.ts');

function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0001_resume.sql', '0002_auth.sql', '0003_email_verification.sql']) {
    sqlite.exec(readFileSync(join(__dirname, '../cloudflare/migrations', file), 'utf8'));
  }
  function prepare(sql, values = []) {
    return {
      bind: (...args) => prepare(sql, args),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
    };
  }
  return { sqlite, prepare, batch: async statements => {
    sqlite.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
}

test('email challenge verifies once, limits attempts and preserves profiles', async () => {
  process.env.AUTH_CODE_SECRET = 'test-only-secret-with-at-least-32-characters';
  process.env.RESEND_API_KEY = 'test-only';
  process.env.AUTH_FROM_EMAIL = 'test@example.com';
  const originalFetch = global.fetch;
  let deliveredCode;
  global.fetch = async (_url, options) => {
    deliveredCode = JSON.parse(options.body).text.match(/code is (\d{6})/)[1];
    return { ok: true };
  };
  const db = database();
  try {
    db.sqlite.prepare('INSERT INTO profiles(id,email,created_at,updated_at) VALUES(?,?,?,?)')
      .run('legacy-profile', 'person@example.com', 'now', 'now');
    const id = await beginEmailVerification(db, 'person@example.com', 'correct-password', null, 'test-ip');
    assert.ok(id && deliveredCode);
    assert.equal(await beginEmailVerification(db, 'person@example.com', 'correct-password', null, 'test-ip'), null);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_users').get().n, 0);
    assert.equal(await finishEmailVerification(db, id, deliveredCode === '000000' ? '111111' : '000000'), null);
    const user = await finishEmailVerification(db, id, deliveredCode);
    assert.equal(user.email, 'person@example.com');
    assert.equal(db.sqlite.prepare('SELECT user_id FROM profiles WHERE id=?').get('legacy-profile').user_id, user.id);
    assert.equal(await finishEmailVerification(db, id, deliveredCode), null);
    const second = await beginEmailVerification(db, 'other@example.com', 'correct-password', null, 'test-ip');
    const correct = deliveredCode;
    const wrong = correct === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.equal(await finishEmailVerification(db, second, wrong), null);
    assert.equal(await finishEmailVerification(db, second, correct), null);
    const third = await beginEmailVerification(db, 'expired@example.com', 'correct-password', null, 'test-ip');
    const expiredCode = deliveredCode;
    db.sqlite.prepare("UPDATE auth_email_challenges SET expires_at='2000-01-01' WHERE id=?").run(third);
    assert.equal(await finishEmailVerification(db, third, expiredCode), null);
  } finally { global.fetch = originalFetch; db.sqlite.close(); }
});
