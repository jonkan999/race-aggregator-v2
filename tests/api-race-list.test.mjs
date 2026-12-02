import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchListRpc } from '../api/race-list.js';

test('fetchListRpc retries a failed RPC once and then succeeds', async () => {
  const statuses = [502, 200];
  const fetchImpl = async () => {
    const status = statuses.shift();
    return new Response(status === 200 ? '{"total":1,"rows":[]}' : '{"error":"upstream"}', { status });
  };
  const result = await fetchListRpc('https://example.supabase.co', 'test-key', { p_country_code: 'se' }, fetchImpl);
  assert.equal(result.ok, true);
  assert.equal(result.text, '{"total":1,"rows":[]}');
  assert.equal(statuses.length, 0);
});

test('fetchListRpc returns not-ok after two upstream failures', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response('nope', { status: 500 });
  };
  const result = await fetchListRpc('https://example.supabase.co', 'test-key', { p_country_code: 'se' }, fetchImpl);
  assert.equal(result.ok, false);
  assert.equal(calls, 2);
});
