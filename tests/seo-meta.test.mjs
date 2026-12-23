import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHreflangLinks,
  hreflangTagFromLanguageCode,
  fitMetaDescription,
  INDEXABLE_ROBOTS_CONTENT,
  marketCurrency,
  organizationSameAsUrls,
  parsePriceAmount,
  robotsMetaContent,
  truncateAtWord,
} from '../src/lib/seoMeta.js';
import { loadIndexYaml } from '../src/lib/content.ts';
import { toServingBaseUrl } from '../scripts/generate-sitemap.mjs';
import { filterUpcomingMarkers } from '../scripts/export-markers.mjs';

test('robots meta: indexable pages request large image previews', () => {
  assert.equal(robotsMetaContent({ noindex: false }), INDEXABLE_ROBOTS_CONTENT);
  assert.equal(robotsMetaContent(), INDEXABLE_ROBOTS_CONTENT);
  assert.equal(robotsMetaContent({ noindex: true }), 'noindex');
});

test('organization sameAs: only https profiles from the market footer', () => {
  const se = loadIndexYaml('se', 'native');
  const urls = organizationSameAsUrls(se.footer?.social_links);
  assert.ok(urls.length >= 2);
  assert.ok(urls.every((u) => u.startsWith('https://')));
  assert.ok(urls.some((u) => u.includes('facebook.com')));
  const empty = organizationSameAsUrls({ facebook: '', instagram: 'http://insecure.example' });
  assert.deepEqual(empty, []);
});

test('organization sameAs: dedupes identical profile URLs', () => {
  const urls = organizationSameAsUrls({
    facebook: 'https://www.facebook.com/example',
    instagram: 'https://www.facebook.com/example',
  });
  assert.deepEqual(urls, ['https://www.facebook.com/example']);
});

test('hreflang: native page lists self, en and x-default', () => {
  assert.deepEqual(
    buildHreflangLinks({ locale: 'native', nativeLang: 'de', currentUrl: 'https://www.a.de/', alternateUrl: 'https://www.a.de/en/' }),
    [
      { hreflang: 'de', href: 'https://www.a.de/' },
      { hreflang: 'en', href: 'https://www.a.de/en/' },
      { hreflang: 'x-default', href: 'https://www.a.de/' },
    ],
  );
});

test('hreflang: single-language native English uses BCP47 and x-default', () => {
  assert.deepEqual(
    buildHreflangLinks({
      locale: 'native',
      nativeLang: 'en-GB',
      currentUrl: 'https://www.runningcalendaruk.com/race-calendar/',
      alternateUrl: undefined,
    }),
    [
      { hreflang: 'en-GB', href: 'https://www.runningcalendaruk.com/race-calendar/' },
      { hreflang: 'x-default', href: 'https://www.runningcalendaruk.com/race-calendar/' },
    ],
  );
  assert.equal(hreflangTagFromLanguageCode('en_IE'), 'en-IE');
});

test('hreflang: en page points native language at the native url (not sv)', () => {
  const links = buildHreflangLinks({ locale: 'en', nativeLang: 'cs', currentUrl: 'https://www.x.com/en/', alternateUrl: 'https://www.x.com/' });
  assert.deepEqual(links.map((l) => l.hreflang), ['cs', 'en', 'x-default']);
  assert.equal(links[0].href, 'https://www.x.com/');
  assert.equal(links[1].href, 'https://www.x.com/en/');
});

test('meta description lands in 120-160 chars', () => {
  const short = fitMetaDescription('Blodomloppet Jämtland', ['13 maj 2027, Östersund', '5 km, 10 km', 'Landsväg', 'Loppkartan — alla lopp i Sverige på en karta']);
  assert.ok(short.length <= 160, short);
  assert.ok(short.length >= 60, short);
  const long = fitMetaDescription('x '.repeat(200));
  assert.ok(long.length <= 160);
  assert.equal(truncateAtWord('hello world', 160), 'hello world');
});

test('price parsing and currency', () => {
  assert.equal(parsePriceAmount('350 kr'), 350);
  assert.equal(parsePriceAmount('€25,50'), 25.5);
  assert.equal(parsePriceAmount('1 200 Kč'), 1200);
  assert.equal(parsePriceAmount('Free'), null);
  assert.equal(marketCurrency('se'), 'SEK');
  assert.equal(marketCurrency('de'), 'EUR');
});

test('serving base url uses www', () => {
  assert.equal(toServingBaseUrl('https://loppkartan.se/'), 'https://www.loppkartan.se');
  assert.equal(toServingBaseUrl('https://www.loppkartan.se'), 'https://www.loppkartan.se');
  assert.equal(toServingBaseUrl('https://terminovkabehov.com'), 'https://www.terminovkabehov.com');
});

test('markers keep only upcoming dates', () => {
  const out = filterUpcomingMarkers(
    [
      { id: 1, race_dates: ['20250101'] },
      { id: 2, race_dates: ['20250101', '20261020'] },
    ],
    '20261013',
  );
  assert.deepEqual(out, [{ id: 2, race_dates: ['20261020'], race_date: '20261020' }]);
});

test('compactMarker drops unused fields and the market origin', async () => {
  const { compactMarker } = await import('../scripts/export-markers.mjs');
  const out = compactMarker({ id: 'uuid', domain_name: 'x', latitude: 52.123456789, longitude: 9.1, county: null,
    race_type: 'road', origin_country: 'de', website: 'https://a', race_date: '20261101', race_dates: ['20261101'] }, 'de');
  assert.deepEqual(out, { domain_name: 'x', latitude: 52.12346, longitude: 9.1, race_type: 'road', race_dates: ['20261101'] });
  assert.equal(compactMarker({ domain_name: 'y', origin_country: 'pl' }, 'de').origin_country, 'pl');
});
