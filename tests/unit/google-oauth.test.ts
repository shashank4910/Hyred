import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleStateHash, matchesGoogleState, safeAuthNext } from '../../lib/google-oauth';

test('Google state must match the browser cookie', async () => {
  assert.equal(matchesGoogleState('random-state', 'random-state'), true);
  assert.equal(matchesGoogleState('random-state', undefined), false);
  assert.equal(matchesGoogleState('random-state', 'random-statu'), false);
  assert.equal(matchesGoogleState(null, undefined), false);
  assert.equal(await googleStateHash('state'), await googleStateHash('state'));
  assert.notEqual(await googleStateHash('state'), await googleStateHash('other'));
});

test('return paths stay on the application', () => {
  assert.equal(safeAuthNext('/ats-checker?from=scan'), '/ats-checker?from=scan');
  for (const path of ['//evil.example', '/\\evil.example', 'https://evil.example', '/\n/evil.example', null]) {
    assert.equal(safeAuthNext(path), '/');
  }
});
