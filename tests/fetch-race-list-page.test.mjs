import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchRaceListFromCachedApi } from '../src/lib/fetchRaceListFromCachedApi.ts';

const params = {
  p_country_code: 'se',
  p_page: 1,
  p_page_size: 20,
  p_county: null,
  p_origin_country: null,
  p_include_neighboring: false,
  p_neighbor_countries: null,
  p_race_type: null,
  p_date_from: null,
  p_date_to: null,
  p_month: null,
  p_distance_min_km: null,
  p_distance_max_km: null,
};

function jsonResponse(status, body, contentType = 'application/json') {
  return new Response(JSON.stringify(body), {
    status,
    headers: contentType ? { 'content-type': contentType } : undefined,
  });
}

test('cached API success is returned without a retry', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return jsonResponse(200, { total: 1, rows: [] });
  };
  const result = await fetchRaceListFromCachedApi(params, fetchImpl);
  assert.deepEqual(result, { ok: true, data: { total: 1, rows: [] } });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\/api\/race-list\?/);
  assert.match(calls[0], /p_country_code=se/);
});

test('cached API retries a 502 once, then succeeds', async () => {
  const statuses = [502, 200];
  const fetchImpl = async () => jsonResponse(statuses.shift(), statuses.length ? { error: 'list_rpc_failed' } : { total: 2, rows: [] });
  const result = await fetchRaceListFromCachedApi(params, fetchImpl);
  assert.equal(result.ok, true);
  assert.equal(result.data.total, 2);
  assert.equal(statuses.length, 0);
});

test('cached API 404 is missing (local preview) and is not retried', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
  };
  const result = await fetchRaceListFromCachedApi(params, fetchImpl);
  assert.deepEqual(result, { ok: false, reason: 'missing' });
  assert.equal(calls, 1);
});

test('cached API gives up after two 502s rather than falling back', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse(502, { error: 'list_rpc_failed' });
  };
  const result = await fetchRaceListFromCachedApi(params, fetchImpl);
  assert.deepEqual(result, { ok: false, reason: 'failed' });
  assert.equal(calls, 2);
});
