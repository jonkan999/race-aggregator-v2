import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceDetailRoute } from '../src/lib/raceDetailRoutePage.ts';
import { buildHreflangLinks, hreflangTagFromLanguageCode } from '../src/lib/seoMeta.js';
import { loadIndexYaml } from '../src/lib/content.ts';
import { isDomesticOrigin } from '../src/lib/neighboringSelection.ts';

function domesticSample(rows, countryCode) {
  return rows.rows.find(
    (row) => row.domain_name && isDomesticOrigin(row.origin_country, countryCode),
  );
}

test('native English race detail routes omit /en/ alternates', async () => {
  const knownDomains = {
    gb: 'aonach_mor_uphill_2027_new_year',
    ie: 'goal_mile',
  };
  for (const countryCode of ['gb', 'ie']) {
    const nativeContent = loadIndexYaml(countryCode, 'native');
    const rows = await import('../src/lib/raceListSsg.ts').then((m) => m.getAllRaceListRows(countryCode));
    const domain =
      knownDomains[countryCode] ?? domesticSample(rows, countryCode)?.domain_name ?? '';
    assert.ok(domain, `${countryCode} race row`);

    const nativeRoute = await loadRaceDetailRoute({
      countryCode,
      locale: 'native',
      domain,
    });
    assert.ok('canonicalPath' in nativeRoute);
    assert.equal(nativeRoute.alternateHref, undefined);

    const baseUrl = String(nativeContent.base_url ?? '').replace(/\/$/, '');
    const hreflangs = buildHreflangLinks({
      locale: 'native',
      nativeLang: nativeContent.country_language_code ?? 'en',
      currentUrl: `${baseUrl}${nativeRoute.canonicalPath}`,
      alternateUrl: undefined,
    });
    assert.ok(!hreflangs.some((entry) => entry.href.includes('/en/')));
    assert.equal(hreflangTagFromLanguageCode(nativeContent.country_language_code), hreflangs[0].hreflang);
  }
});

test('bilingual markets keep reciprocal race detail alternates', async () => {
  const rows = await import('../src/lib/raceListSsg.ts').then((m) => m.getAllRaceListRows('se'));
  const sample = domesticSample(rows, 'se');
  assert.ok(sample);

  const nativeRoute = await loadRaceDetailRoute({
    countryCode: 'se',
    locale: 'native',
    domain: sample.domain_name,
  });
  assert.ok('alternateHref' in nativeRoute);
  assert.match(nativeRoute.alternateHref, /^\/en\/race-pages\//);

  const englishRoute = await loadRaceDetailRoute({
    countryCode: 'se',
    locale: 'en',
    domain: sample.domain_name,
  });
  assert.match(englishRoute.alternateHref, /^\/loppsidor\//);
});