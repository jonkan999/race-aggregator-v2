import assert from 'node:assert/strict';
import test from 'node:test';
import { loadIndexYaml } from '../src/lib/content.ts';
import {
  findRegionCitySlugOverlaps,
  listRegionCityOverlapRedirects,
  regionCityOverlapRedirectRows,
} from '../src/lib/regionCityOverlap.ts';
import {
  getBrowseOverviewData,
  listRegionCityOverlapRedirectsForLocale,
} from '../src/lib/raceBrowse.ts';
import { missingRegionCityOverlapRedirects } from '../scripts/check-duplicate-race-lists.mjs';
import { redirectDestinationMap } from '../scripts/lib/duplicate-race-lists.mjs';
import { filterConfigsForMarket, loadRedirectConfigs } from '../scripts/merge-vercel-redirects.mjs';
import path from 'node:path';

test('same slug county/city pairs produce city → county 308 rows', () => {
  const rows = regionCityOverlapRedirectRows({
    cityHref: '/laufkalender/staedte/berlin/',
    countyHref: '/laufkalender/berlin/',
    market: 'de',
  });
  assert.equal(rows.length, 3);
  assert.ok(rows.some((row) => row.source === '/laufkalender/staedte/berlin/:path*'));
  assert.equal(rows[0].destination, '/laufkalender/berlin/');
  const pathRow = rows.find((row) => row.source.endsWith('/:path*'));
  assert.ok(pathRow);
  assert.equal(pathRow.destination, '/laufkalender/berlin/:path*');
});

test('Germany native overview merges Berlin, Hamburg and Bremen city calendars', async () => {
  const content = loadIndexYaml('de', 'native');
  const overview = await getBrowseOverviewData({ countryCode: 'de', locale: 'native', content });
  const slugs = new Set(overview.regionCityOverlaps.map((pair) => pair.county.slug));
  assert.ok(slugs.has('berlin'));
  assert.ok(slugs.has('hamburg'));
  assert.ok(slugs.has('bremen'));
  assert.equal(overview.cities.some((city) => city.slug === 'berlin'), false);
});

test('Sweden and Norway overlap redirects are covered in config', async () => {
  for (const market of ['se', 'no', 'de']) {
    assert.deepEqual(await missingRegionCityOverlapRedirects(market), [], market);
  }
});

test('redirect map resolves generated city base to county calendar', async () => {
  const native = await listRegionCityOverlapRedirectsForLocale({
    countryCode: 'no',
    locale: 'native',
    content: loadIndexYaml('no', 'native'),
  });
  const redirectTo = redirectDestinationMap(
    filterConfigsForMarket(loadRedirectConfigs(path.join(process.cwd(), 'config', 'redirects')), 'no').flatMap(
      (config) => config.redirects,
    ),
  );
  const osloCity = native.find((row) => row.source.includes('/byer/oslo/'));
  assert.ok(osloCity);
  assert.equal(redirectTo.get('/terminliste/byer/oslo/'), osloCity.destination);
});

test('listRegionCityOverlapRedirects expands overview overlaps', () => {
  const overlaps = findRegionCitySlugOverlaps({
    counties: [{ key: 'Oslo', label: 'Oslo', slug: 'oslo', href: '/terminliste/oslo/', count: 10 }],
    cities: [{ key: 'Oslo', label: 'Oslo', slug: 'oslo', href: '/terminliste/byer/oslo/', count: 10 }],
  });
  const redirects = listRegionCityOverlapRedirects(overlaps);
  assert.equal(redirects.length, 3);
  assert.equal(redirects[0].destination, '/terminliste/oslo/');
});