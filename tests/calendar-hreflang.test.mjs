import assert from 'node:assert/strict';
import test from 'node:test';
import { getCalendarAlternateHref } from '../src/lib/calendarAlternates.ts';
import { loadIndexYaml } from '../src/lib/content.ts';
import {
  findMatchingBrowseCategory,
  getBrowseCategoryEntries,
  getBrowseOverviewData,
  getCategoryTypePageHref,
  getRaceListBaseHref,
  getScopedRaceTypeEntries,
} from '../src/lib/raceBrowse.ts';
import { defaultUpcomingRaceListFilters, getRaceListSnapshot } from '../src/lib/raceListSsg.ts';
import { auditCalendarHreflang } from '../scripts/check-calendar-hreflang.mjs';

async function ownHref(countryCode, locale, query) {
  const content = loadIndexYaml(countryCode, locale);
  if (query.kind === 'county' || query.kind === 'month' || query.kind === 'city' || query.kind === 'race-type') {
    const overview = await getBrowseOverviewData({ countryCode, locale, content });
    const list =
      query.kind === 'county'
        ? overview.counties
        : query.kind === 'month'
          ? overview.months
          : query.kind === 'city'
            ? overview.cities
            : overview.types;
    return list.find((item) => item.key === query.key)?.href;
  }
  if (query.kind === 'category') {
    const categories = await getBrowseCategoryEntries({ countryCode, locale, content });
    return findMatchingBrowseCategory(categories, query.category)?.href;
  }
  if (query.kind === 'category-type') {
    const categories = await getBrowseCategoryEntries({ countryCode, locale, content });
    const match = findMatchingBrowseCategory(categories, query.category);
    if (!match) return undefined;
    return getCategoryTypePageHref({
      countryCode,
      locale,
      content,
      categorySlug: match.slug,
      raceTypeKey: query.raceTypeKey,
    });
  }
  if (query.kind === 'county-type' || query.kind === 'month-type') {
    const overview = await getBrowseOverviewData({ countryCode, locale, content });
    const scope =
      query.kind === 'county-type'
        ? overview.counties.find((item) => item.key === query.countyKey)
        : overview.months.find((item) => item.key === query.monthKey);
    if (!scope) return undefined;
    const snapshot = await getRaceListSnapshot(
      countryCode,
      query.kind === 'county-type'
        ? { ...defaultUpcomingRaceListFilters(), county: query.countyKey }
        : { ...defaultUpcomingRaceListFilters(), month: Number.parseInt(query.monthKey, 10) },
    );
    return getScopedRaceTypeEntries({
      rows: snapshot.rows,
      countryCode,
      locale,
      content,
      scopeKind: query.kind === 'county-type' ? 'county' : 'month',
      scopeLabel: scope.label,
      scopeHref: scope.href,
    }).find((item) => item.key === query.raceTypeKey)?.href;
  }
  return undefined;
}

async function pair(countryCode, query) {
  const nativeOwn = await ownHref(countryCode, 'native', query);
  const englishOwn = await ownHref(countryCode, 'en', query);
  const nativeHref = englishOwn
    ? await getCalendarAlternateHref({
        countryCode,
        targetLocale: 'native',
        query,
        currentHref: englishOwn,
      })
    : undefined;
  const englishHref = nativeOwn
    ? await getCalendarAlternateHref({
        countryCode,
        targetLocale: 'en',
        query,
        currentHref: nativeOwn,
      })
    : undefined;
  return { nativeHref, englishHref };
}

function assertReciprocal(label, nativeHref, englishHref) {
  assert.ok(nativeHref, `${label} native href`);
  assert.ok(englishHref, `${label} english href`);
  assert.notEqual(nativeHref, englishHref, label);
}

test('calendar alternates pair by stable key, including translated slugs', async () => {
  const seNative = await getBrowseOverviewData({
    countryCode: 'se',
    locale: 'native',
    content: loadIndexYaml('se', 'native'),
  });
  const seEnglish = await getBrowseOverviewData({
    countryCode: 'se',
    locale: 'en',
    content: loadIndexYaml('se', 'en'),
  });
  const seRoot = {
    native: getRaceListBaseHref('se', 'native', loadIndexYaml('se', 'native')),
    english: getRaceListBaseHref('se', 'en', loadIndexYaml('se', 'en')),
  };

  const stockholm = await pair('se', { kind: 'county', key: 'Stockholms' });
  assert.equal(stockholm.nativeHref, '/loppkalender/stockholm/');
  assert.equal(stockholm.englishHref, '/en/race-calendar/stockholm/');

  const june = seNative.months.find((entry) => entry.key === '06');
  const juneEn = seEnglish.months.find((entry) => entry.key === '06');
  assert.ok(june && juneEn, 'June hubs exist in both languages');
  const junePair = await pair('se', { kind: 'month', key: '06' });
  assert.equal(junePair.nativeHref, june.href);
  assert.equal(junePair.englishHref, juneEn.href);
  assert.match(junePair.nativeHref, /\/juni\/$/);
  assert.match(junePair.englishHref, /\/june\/$/);

  const stockholmOverlap = seNative.regionCityOverlaps.find((entry) => entry.city.key === 'Stockholm');
  assert.ok(stockholmOverlap, 'Stockholm city calendar merges into county slug');
  assert.equal(stockholmOverlap.county.href, '/loppkalender/stockholm/');

  const city = seNative.cities.find((entry) => entry.key === 'Göteborg') ?? seNative.cities[0];
  assert.ok(city, 'Swedish city hub for hreflang');
  const cityPair = await pair('se', { kind: 'city', key: city.key });
  assert.equal(cityPair.nativeHref, city.href);
  const cityEn = seEnglish.cities.find((entry) => entry.key === city.key);
  assert.ok(cityEn, 'city english twin');
  assert.equal(cityPair.englishHref, cityEn.href);

  const road = await pair('se', { kind: 'race-type', key: 'road' });
  assert.match(road.nativeHref, /\/landsvag\/$/);
  assert.match(road.englishHref, /\/road\/$/);
  assert.notEqual(road.englishHref, seRoot.english);

  for (const kind of ['county', 'month', 'city', 'race-type']) {
    const nativeList =
      kind === 'county' ? seNative.counties : kind === 'month' ? seNative.months : kind === 'city' ? seNative.cities : seNative.types;
    const englishList =
      kind === 'county' ? seEnglish.counties : kind === 'month' ? seEnglish.months : kind === 'city' ? seEnglish.cities : seEnglish.types;
    for (const entry of nativeList) {
      const twin = englishList.find((item) => item.key === entry.key);
      if (!twin) continue;
      const hrefs = await pair('se', { kind, key: entry.key });
      assert.equal(hrefs.nativeHref, entry.href, `${kind} ${entry.key} native`);
      assert.equal(hrefs.englishHref, twin.href, `${kind} ${entry.key} english`);
      assert.notEqual(hrefs.englishHref, seRoot.english, `${kind} ${entry.key} must not fall back to the English root`);
    }
  }

  const nativeCategories = await getBrowseCategoryEntries({
    countryCode: 'se',
    locale: 'native',
    content: loadIndexYaml('se', 'native'),
  });
  const englishCategories = await getBrowseCategoryEntries({
    countryCode: 'se',
    locale: 'en',
    content: loadIndexYaml('se', 'en'),
  });
  const half = nativeCategories.find((entry) => entry.option.kind === 'distance' && entry.option.key === 'half_marathon');
  assert.ok(half, 'native half marathon category');
  const halfPair = await pair('se', { kind: 'category', category: half });
  assert.match(halfPair.nativeHref, /\/halvmarathon\/$/);
  assert.match(halfPair.englishHref, /\/half-marathon\/$/);

  const marathon = nativeCategories.find((entry) => entry.option.kind === 'distance' && entry.option.key === 'marathon');
  assert.ok(marathon?.allTypes.some((type) => type.href.includes('/landsvag/')));
  const marathonLeaf = await pair('se', {
    kind: 'category-type',
    category: marathon,
    raceTypeKey: 'road',
  });
  assertReciprocal('road marathon', marathonLeaf.nativeHref, marathonLeaf.englishHref);
  assert.match(marathonLeaf.nativeHref, /\/landsvag\/marathon\/$/);
  assert.match(marathonLeaf.englishHref, /\/road\/marathon\/$/);

  const countyType = await pair('se', { kind: 'county-type', countyKey: 'Stockholms', raceTypeKey: 'road' });
  assertReciprocal('Stockholm road', countyType.nativeHref, countyType.englishHref);
  assert.match(countyType.nativeHref, /\/stockholm\/landsvag\/$/);
  assert.match(countyType.englishHref, /\/stockholm\/road\/$/);

  const monthType = await pair('se', { kind: 'month-type', monthKey: '06', raceTypeKey: 'road' });
  if (monthType.nativeHref || monthType.englishHref) {
    assert.equal(Boolean(monthType.nativeHref), Boolean(monthType.englishHref));
    assert.match(monthType.nativeHref, /\/juni\/landsvag\/$/);
    assert.match(monthType.englishHref, /\/june\/road\/$/);
  }

  const nativeBackyard = nativeCategories.find((entry) => entry.slug === 'backyard-ultra');
  assert.ok(nativeBackyard, 'native backyard ultra category');
  assert.equal(
    englishCategories.some((entry) => entry.slug === 'backyard-ultra'),
    false,
    'English backyard ultra category hub is collapsed onto the race-type page',
  );
  const collapsedLeaf = await getCalendarAlternateHref({
    countryCode: 'se',
    targetLocale: 'native',
    query: { kind: 'category-type', category: nativeBackyard, raceTypeKey: 'backyard' },
    currentHref: nativeBackyard.href,
  });
  assert.equal(collapsedLeaf, undefined, 'no distinct native leaf when the type slug equals the category slug');
  const backyardAsCategory = await getCalendarAlternateHref({
    countryCode: 'se',
    targetLocale: 'en',
    query: { kind: 'category', category: nativeBackyard },
    currentHref: nativeBackyard.href,
  });
  assert.equal(
    backyardAsCategory,
    undefined,
    'no separate English category hub; backyard pairs through the race-type page',
  );
  const backyardType = await pair('se', { kind: 'race-type', key: 'backyard' });
  assert.match(backyardType.nativeHref, /\/alla-lan\/backyard-ultra\/$/);
  assert.match(backyardType.englishHref, /\/all-regions\/backyard\/$/);
  assert.doesNotMatch(backyardType.englishHref, /backyard-ultra/);

  const de = await pair('de', { kind: 'county', key: 'Nordrhein-Westfalen' });
  assert.match(de.nativeHref, /\/nordrhein-westfalen\/$/);
  assert.match(de.englishHref, /\/north-rhine-westphalia\/$/);

  const dk = await pair('dk', { kind: 'county', key: 'Hovedstaden' });
  assert.match(dk.nativeHref, /\/hovedstaden\/$/);
  assert.match(dk.englishHref, /\/capital-region\/$/);
  assert.doesNotMatch(dk.nativeHref, /kobenhavn/);
  assert.doesNotMatch(dk.englishHref, /kobenhavn/);

  assert.equal(
    await getCalendarAlternateHref({
      countryCode: 'se',
      targetLocale: 'en',
      query: { kind: 'county', key: 'does-not-exist' },
      currentHref: '/loppkalender/missing/',
    }),
    undefined,
  );
});

test('Norway synonym categories collapse to one native URL with a reciprocal English URL', async () => {
  const nativeContent = loadIndexYaml('no', 'native');
  const englishContent = loadIndexYaml('no', 'en');
  const nativeCategories = await getBrowseCategoryEntries({
    countryCode: 'no',
    locale: 'native',
    content: nativeContent,
  });
  const englishCategories = await getBrowseCategoryEntries({
    countryCode: 'no',
    locale: 'en',
    content: englishContent,
  });

  const halves = nativeCategories.filter(
    (entry) => entry.option.kind === 'distance' && entry.option.minKm === 20 && entry.option.maxKm === 22,
  );
  const marathons = nativeCategories.filter(
    (entry) => entry.option.kind === 'distance' && entry.option.minKm === 40 && entry.option.maxKm === 44,
  );
  assert.deepEqual(
    halves.map((entry) => entry.href),
    ['/terminliste/alle-fylker/halvmaraton/'],
  );
  assert.deepEqual(
    marathons.map((entry) => entry.href),
    ['/terminliste/alle-fylker/maraton/'],
  );
  assert.equal(
    englishCategories.filter((entry) => entry.href.endsWith('/half-marathon/')).length,
    1,
  );
  assert.equal(
    englishCategories.filter((entry) => entry.href.endsWith('/marathon/')).length,
    1,
  );

  const half = halves[0];
  const marathon = marathons[0];
  assert.equal(
    await getCalendarAlternateHref({
      countryCode: 'no',
      targetLocale: 'en',
      query: { kind: 'category', category: half },
      currentHref: half.href,
    }),
    '/en/race-calendar/all-regions/half-marathon/',
  );
  assert.equal(
    await getCalendarAlternateHref({
      countryCode: 'no',
      targetLocale: 'native',
      query: { kind: 'category', category: englishCategories.find((entry) => entry.href.endsWith('/half-marathon/')) },
      currentHref: '/en/race-calendar/all-regions/half-marathon/',
    }),
    '/terminliste/alle-fylker/halvmaraton/',
  );
  assert.equal(
    await getCalendarAlternateHref({
      countryCode: 'no',
      targetLocale: 'en',
      query: { kind: 'category', category: marathon },
      currentHref: marathon.href,
    }),
    '/en/race-calendar/all-regions/marathon/',
  );

  const keptLeaves = [
    ['/terminliste/alle-fylker/landevei/halvmaraton/', '/en/race-calendar/all-regions/road/half-marathon/', 'road'],
    ['/terminliste/alle-fylker/landevei/maraton/', '/en/race-calendar/all-regions/road/marathon/', 'road'],
    ['/terminliste/alle-fylker/trailfjellop/halvmaraton/', '/en/race-calendar/all-regions/trail/half-marathon/', 'trail'],
    ['/terminliste/alle-fylker/trailfjellop/maraton/', '/en/race-calendar/all-regions/trail/marathon/', 'trail'],
  ];
  for (const [nativeHref, englishHref, raceTypeKey] of keptLeaves) {
    const slug = nativeHref.split('/').filter(Boolean).at(-1);
    const category = nativeCategories.find((entry) => entry.slug === slug);
    assert.ok(category?.allTypes.some((type) => type.href === nativeHref), nativeHref);
    const declared = await getCalendarAlternateHref({
      countryCode: 'no',
      targetLocale: 'en',
      query: { kind: 'category-type', category, raceTypeKey },
      currentHref: nativeHref,
    });
    assert.equal(declared, englishHref, nativeHref);
    const back = await getCalendarAlternateHref({
      countryCode: 'no',
      targetLocale: 'native',
      query: { kind: 'category-type', category, raceTypeKey },
      currentHref: englishHref,
    });
    assert.equal(back, nativeHref, englishHref);
  }
});

test('hreflang audit rejects a one-way pair and accepts a reciprocal one', () => {
  const broken = auditCalendarHreflang({
    nativeListPath: '/loppkalender/',
    englishListPath: '/en/race-calendar/',
    expectedNativeLang: 'sv',
    pages: [
      {
        path: '/loppkalender/stockholm/',
        canonical: 'https://www.loppkartan.se/loppkalender/stockholm/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/stockholm/',
          en: 'https://www.loppkartan.se/en/race-calendar/',
          'x-default': 'https://www.loppkartan.se/loppkalender/stockholm/',
        },
      },
      {
        path: '/en/race-calendar/stockholm/',
        canonical: 'https://www.loppkartan.se/en/race-calendar/stockholm/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/stockholm/',
          en: 'https://www.loppkartan.se/en/race-calendar/stockholm/',
          'x-default': 'https://www.loppkartan.se/loppkalender/stockholm/',
        },
      },
      {
        path: '/en/race-calendar/',
        canonical: 'https://www.loppkartan.se/en/race-calendar/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/',
          en: 'https://www.loppkartan.se/en/race-calendar/',
          'x-default': 'https://www.loppkartan.se/loppkalender/',
        },
      },
      {
        path: '/loppkalender/',
        canonical: 'https://www.loppkartan.se/loppkalender/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/',
          en: 'https://www.loppkartan.se/en/race-calendar/',
          'x-default': 'https://www.loppkartan.se/loppkalender/',
        },
      },
    ],
  });
  assert.ok(broken.some((line) => line.includes('English calendar root')));
  assert.ok(broken.some((line) => line.includes('is not returned')));

  const fixed = auditCalendarHreflang({
    nativeListPath: '/loppkalender/',
    englishListPath: '/en/race-calendar/',
    expectedNativeLang: 'sv',
    pages: [
      {
        path: '/loppkalender/',
        canonical: 'https://www.loppkartan.se/loppkalender/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/',
          en: 'https://www.loppkartan.se/en/race-calendar/',
          'x-default': 'https://www.loppkartan.se/loppkalender/',
        },
      },
      {
        path: '/en/race-calendar/',
        canonical: 'https://www.loppkartan.se/en/race-calendar/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/',
          en: 'https://www.loppkartan.se/en/race-calendar/',
          'x-default': 'https://www.loppkartan.se/loppkalender/',
        },
      },
      {
        path: '/loppkalender/stockholm/',
        canonical: 'https://www.loppkartan.se/loppkalender/stockholm/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/stockholm/',
          en: 'https://www.loppkartan.se/en/race-calendar/stockholm/',
          'x-default': 'https://www.loppkartan.se/loppkalender/stockholm/',
        },
      },
      {
        path: '/en/race-calendar/stockholm/',
        canonical: 'https://www.loppkartan.se/en/race-calendar/stockholm/',
        hreflang: {
          sv: 'https://www.loppkartan.se/loppkalender/stockholm/',
          en: 'https://www.loppkartan.se/en/race-calendar/stockholm/',
          'x-default': 'https://www.loppkartan.se/loppkalender/stockholm/',
        },
      },
      {
        path: '/en/race-calendar/all-regions/backyard/backyard-ultra/',
        canonical: 'https://www.loppkartan.se/en/race-calendar/all-regions/backyard/backyard-ultra/',
        hreflang: {
          en: 'https://www.loppkartan.se/en/race-calendar/all-regions/backyard/backyard-ultra/',
        },
      },
    ],
    isRedirect: (pathname) => pathname === '/lobekalender/kobenhavn/',
  });
  assert.ok(
    fixed.some((line) => line.includes('backyard-ultra') && line.includes('no native hreflang')),
  );

  const redirected = auditCalendarHreflang({
    nativeListPath: '/lobekalender/',
    englishListPath: '/en/race-calendar/',
    expectedNativeLang: 'da',
    pages: [
      {
        path: '/lobekalender/hovedstaden/',
        canonical: 'https://www.lobskalender.dk/lobekalender/hovedstaden/',
        hreflang: {
          da: 'https://www.lobskalender.dk/lobekalender/hovedstaden/',
          en: 'https://www.lobskalender.dk/lobekalender/kobenhavn/',
          'x-default': 'https://www.lobskalender.dk/lobekalender/hovedstaden/',
        },
      },
    ],
    isRedirect: (pathname) => pathname === '/lobekalender/kobenhavn/',
  });
  assert.ok(redirected.some((line) => line.includes('redirect')));
});
