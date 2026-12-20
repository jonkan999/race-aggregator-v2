import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findCountryByRaceListSlug,
  loadIndexYaml,
  raceListSlug,
} from '../src/lib/content.ts';

const previousMarketCode = process.env.MARKET_CODE;

test.after(() => {
  if (previousMarketCode == null) delete process.env.MARKET_CODE;
  else process.env.MARKET_CODE = previousMarketCode;
});

test('laufkalender slug is shared by at and de; MARKET_CODE picks the deploying market', () => {
  const atSlug = raceListSlug(loadIndexYaml('at', 'native'), 'at');
  const deSlug = raceListSlug(loadIndexYaml('de', 'native'), 'de');
  assert.equal(atSlug, 'laufkalender');
  assert.equal(deSlug, 'laufkalender');

  process.env.MARKET_CODE = 'at';
  assert.equal(findCountryByRaceListSlug('laufkalender', 'native'), 'at');

  process.env.MARKET_CODE = 'de';
  assert.equal(findCountryByRaceListSlug('laufkalender', 'native'), 'de');
});