import assert from 'node:assert/strict';
import test from 'node:test';
import { loadIndexYaml } from '../src/lib/content.ts';
import {
  attachTypeNoun,
  composeListHeading,
  countClause,
  nounForCount,
  pluralCategory,
  withComposerHeading,
  yearLabelFromRows,
} from '../src/lib/listHeading.js';
import listHeadingConfig from '../config/list-heading.json' with { type: 'json' };
import { renderListHeading } from '../src/lib/listPageHeading.ts';
import { findListHeadingProblems, isRaceDetailIndexPath } from '../scripts/check-list-headings.mjs';

const windowBounds = { dateFrom: '2026-12-08', dateTo: '2027-12-08' };
const spanningRows = [{ race_dates: [['20261220']] }, { race_dates: [['20270601']] }];
const singleYearRows = [{ race_dates: [['20270601']] }];

function heading(countryCode, locale, extra) {
  const content = loadIndexYaml(countryCode, locale);
  return renderListHeading({
    countryCode,
    locale,
    content,
    count: 40,
    rows: spanningRows,
    bounds: windowBounds,
    ...extra,
  });
}

test('year label is a single year or an en-dash range from the rendered rows', () => {
  assert.equal(yearLabelFromRows(spanningRows, windowBounds), '2026–2027');
  assert.equal(yearLabelFromRows(singleYearRows, windowBounds), '2027');
  assert.equal(yearLabelFromRows([{ race_dates: [['20200101']] }], windowBounds), '2026–2027');
  assert.equal(yearLabelFromRows([], windowBounds), '2026–2027');
});

const EDGE_COUNTS = [1, 2, 5, 11, 12, 21, 22, 101, 111, 112, 141, 1982];

test('CLDR plural categories for list-count edge cases', () => {
  const expectPl = {
    1: 'one',
    2: 'few',
    5: 'many',
    11: 'many',
    12: 'many',
    21: 'many',
    22: 'few',
    101: 'many',
    111: 'many',
    112: 'many',
    141: 'many',
    1982: 'few',
  };
  for (const n of EDGE_COUNTS) {
    assert.equal(pluralCategory('pl', n), expectPl[n], `pl ${n}`);
  }
  for (const n of EDGE_COUNTS) {
    const cat = pluralCategory('cs', n);
    if (n === 1) assert.equal(cat, 'one');
    else if (n >= 2 && n <= 4) assert.equal(cat, 'few', `cs ${n}`);
    else assert.equal(cat, 'many', `cs ${n}`);
  }
  for (const n of EDGE_COUNTS) {
    const cat = pluralCategory('sk', n);
    if (n === 1) assert.equal(cat, 'one');
    else if (n >= 2 && n <= 4) assert.equal(cat, 'few', `sk ${n}`);
    else assert.equal(cat, 'many', `sk ${n}`);
  }
  assert.equal(pluralCategory('sr', 141), 'one');
  assert.equal(pluralCategory('sr', 22), 'few');
  assert.equal(pluralCategory('sr', 112), 'many');

  const fiTpl = listHeadingConfig.markets.fi.native;
  assert.equal(nounForCount(141, fiTpl), 'kilpailua');
  const plTpl = listHeadingConfig.markets.pl.native;
  assert.equal(countClause(141, plTpl), '(141 biegów)');
});

test('count is omitted under 3 and follows singular, few and plural', () => {
  const swedish = { plural: 'one-other', nouns: { one: 'lopp', other: 'lopp' } };
  const polish = { plural: 'pl', nouns: { one: 'bieg', few: 'biegi', many: 'biegów' } };
  const lithuanian = { plural: 'lt', nouns: { one: 'bėgimas', few: 'bėgimai', many: 'bėgimų' } };
  const romanian = { plural: 'ro', nouns: { one: 'cursă', few: 'curse', many: 'de curse' } };
  assert.equal(countClause(0, swedish), '');
  assert.equal(countClause(1, swedish), '');
  assert.equal(countClause(2, swedish), '');
  assert.equal(countClause(3, swedish), '(3 lopp)');
  assert.equal(nounForCount(1, polish), 'bieg');
  assert.equal(nounForCount(3, polish), 'biegi');
  assert.equal(nounForCount(5, polish), 'biegów');
  assert.equal(nounForCount(22, polish), 'biegi');
  assert.equal(nounForCount(21, polish), 'biegów');
  assert.equal(nounForCount(141, polish), 'biegów');
  assert.equal(nounForCount(21, lithuanian), 'bėgimas');
  assert.equal(nounForCount(3, lithuanian), 'bėgimai');
  assert.equal(nounForCount(10, lithuanian), 'bėgimų');
  assert.equal(nounForCount(3, romanian), 'curse');
  assert.equal(nounForCount(23, romanian), 'de curse');
});

test('type noun is not glued twice or onto a multi-word label', () => {
  const swedish = { type_noun: 'lopp', type_stem: 'lopp', type_mode: 'glue' };
  assert.equal(attachTypeNoun('Terräng', swedish), 'Terränglopp');
  assert.equal(attachTypeNoun('Tidslopp', swedish), 'Tidslopp');
  assert.equal(attachTypeNoun('Backyard Ultra', swedish), 'Backyard Ultra lopp');
  const polish = { type_noun: 'biegi', type_stem: 'bieg', type_mode: 'space' };
  assert.equal(attachTypeNoun('Bieg uliczny', polish), 'Bieg uliczny');
  assert.equal(attachTypeNoun('Backyard Ultra', polish), 'Backyard Ultra biegi');
});

test('brand drops before the count, and the H1 stays the keyword plus place', () => {
  const template = { plural: 'one-other', nouns: { one: 'lopp', other: 'lopp' } };
  const short = composeListHeading({
    keyword: 'Lopp',
    place: 'i Sverige',
    yearLabel: '2026–2027',
    count: 254,
    template,
    brand: 'Loppkartan',
  });
  assert.equal(short.h1, 'Lopp i Sverige');
  assert.equal(short.title, 'Lopp i Sverige 2026–2027 (254 lopp) | Loppkartan');
  assert.ok(short.title.length <= 65, short.title);
  assert.notEqual(short.title, short.h1);

  const long = composeListHeading({
    keyword: 'Läufe',
    place: 'im Land Mecklenburg-Vorpommern und Umgebung',
    yearLabel: '2026–2027',
    count: 120,
    template: { plural: 'one-other', nouns: { one: 'Lauf', other: 'Läufe' } },
    brand: 'LaufRennen',
  });
  assert.equal(long.brandIncluded, false);
  assert.ok(long.title.length <= 70, long.title);
  assert.equal(long.title.includes('LaufRennen'), false);
});

test('composer wins over a stored SEO title and uses the locative', () => {
  const cached = {
    title: 'Helsinki — juoksukalenteri ja kilpailut',
    h1: 'Helsinki kilpailut',
    metaDescription: 'Helsingin juoksukalenteri ja lähialueen juoksukilpailut.',
    paragraph: 'Cached paragraph stays.',
  };
  const composed = heading('fi', 'native', { kind: 'city', label: 'Helsinki', count: 46 });
  const page = withComposerHeading(cached, composed);
  assert.equal(page.metaDescription, cached.metaDescription);
  assert.equal(page.paragraph, cached.paragraph);
  assert.equal(page.h1, 'Juoksukilpailut Helsingissä');
  assert.match(page.title, /^Juoksukilpailut Helsingissä 2026–2027 \(46 kilpailua\)/);
  assert.equal(page.title.includes('Helsinki —'), false);
  assert.equal(page.h1.includes('suomi-juoksu'), false);
});

test('sample markets put the keyword and the locative first', () => {
  const se = heading('se', 'native', { kind: 'country' });
  assert.equal(se.h1, 'Lopp i Sverige');
  assert.match(se.title, /^Lopp i Sverige 2026–2027 \(40 lopp\) \| Loppkartan$/);

  const stockholm = heading('se', 'native', { kind: 'city', label: 'Stockholm' });
  const stockholmCounty = heading('se', 'native', { kind: 'county', label: 'Stockholm', countyKey: 'Stockholms' });
  assert.equal(stockholm.h1, 'Lopp i Stockholm');
  assert.equal(stockholmCounty.h1, 'Lopp i Stockholms län');
  assert.notEqual(stockholm.title, stockholmCounty.title);

  const oslo = heading('no', 'native', { kind: 'city', label: 'Oslo', count: 195 });
  assert.match(oslo.title, /^Løp i Oslo 2026/);
  assert.match(oslo.title, /\| Lopskalender$/);
  const osloCounty = heading('no', 'native', { kind: 'county', label: 'Oslo', countyKey: 'Oslo' });
  assert.equal(osloCounty.h1, 'Løp i Oslo fylke');

  const warsaw = heading('pl', 'native', { kind: 'city', label: 'Warszawa' });
  assert.equal(warsaw.h1, 'Biegi w Warszawie');
  assert.match(warsaw.title, /w Warszawie 2026–2027 \(40 biegów\) \| BiegajPL$/);
  const mazovia = heading('pl', 'native', { kind: 'county', label: 'Mazowieckie', countyKey: 'Mazowieckie' });
  assert.equal(mazovia.h1, 'Biegi na Mazowszu');
  const marathon = heading('pl', 'native', { kind: 'category', label: 'Maraton' });
  assert.equal(marathon.h1, 'Maraton w Polsce');

  const berlin = heading('de', 'native', { kind: 'city', label: 'Berlin' });
  const berlinLand = heading('de', 'native', { kind: 'county', label: 'Berlin', countyKey: 'Berlin' });
  assert.equal(berlin.h1, 'Läufe in Berlin');
  assert.equal(berlinLand.h1, 'Läufe im Land Berlin');
  const june = heading('de', 'native', { kind: 'month', label: 'Juni', monthKey: '06' });
  assert.equal(june.h1, 'Läufe im Juni');

  const vilnius = heading('lt', 'native', { kind: 'city', label: 'Vilnius' });
  assert.equal(vilnius.h1, 'Bėgimai Vilniuje');
  assert.match(vilnius.title, /Bėgimai Vilniuje 2026–2027 \(40 bėgimų\)/);

  const englishOslo = heading('no', 'en', { kind: 'city', label: 'Oslo' });
  assert.equal(englishOslo.h1, 'Races in Oslo');
  assert.match(englishOslo.title, /\| Lopskalender$/);
  const englishCounty = heading('no', 'en', { kind: 'county', label: 'Oslo', countyKey: 'Oslo' });
  assert.equal(englishCounty.h1, 'Races in Oslo county');
});

test('a small count leaves the year and drops the parenthetical', () => {
  const page = heading('se', 'native', { kind: 'city', label: 'Kiruna', count: 2 });
  assert.equal(page.h1, 'Lopp i Kiruna');
  assert.equal(page.title, 'Lopp i Kiruna 2026–2027 | Loppkartan');
  assert.equal(page.countIncluded, false);
});

test('list heading check fails duplicates, missing years and titles over 70', () => {
  const problems = findListHeadingProblems([
    { path: '/a/', title: 'Lopp i Stockholm 2026–2027 (10 lopp) | Loppkartan', h1: 'Lopp i Stockholm', listPage: true },
    { path: '/b/', title: 'Lopp i Stockholm 2026–2027 (10 lopp) | Loppkartan', h1: 'Lopp i Stockholm', listPage: true },
    { path: '/c/', title: 'Lopp utan år | Loppkartan', h1: 'Lopp utan år', listPage: true },
    { path: '/d/', title: 'L'.repeat(71), h1: 'Kort', listPage: true },
    { path: '/e/', title: 'Lopp i Malmö 2027 (4 lopp) | Loppkartan', h1: 'Lopp i Malmö', listPage: true, noindex: true },
    { path: '/race/', title: 'Stockholm Marathon 2027, Stockholm', h1: 'Stockholm Marathon', listPage: false },
  ]);
  const paths = [...new Set(problems.map((problem) => problem.path))].sort();
  assert.deepEqual(paths, ['/a/', '/b/', '/c/', '/d/']);
  assert.equal(problems.some((problem) => problem.reason === 'duplicate-title'), true);
  assert.equal(problems.some((problem) => problem.reason === 'duplicate-h1'), true);
  assert.equal(problems.some((problem) => problem.reason === 'missing-year'), true);
  assert.equal(problems.some((problem) => problem.reason === 'title-length'), true);
});

test('indexable pages in the same locale fail when two share the same title', () => {
  const shared = 'Om oss | Loppkartan';
  const problems = findListHeadingProblems([
    { path: '/om-oss/', title: shared, h1: 'Om oss', listPage: false },
    { path: '/kontakta-oss/', title: shared, h1: 'Kontakta oss', listPage: false },
    { path: '/en/about-us/', title: shared, h1: 'About us', listPage: false },
    { path: '/loppkalender/', title: 'Lopp i Sverige 2027 (40 lopp) | Loppkartan', h1: 'Lopp i Sverige', listPage: true },
  ]);
  assert.ok(
    problems.some(
      (problem) => problem.reason === 'duplicate-title' && problem.path === '/om-oss/' && problem.detail === shared,
    ),
  );
  assert.ok(
    problems.some(
      (problem) => problem.reason === 'duplicate-title' && problem.path === '/kontakta-oss/' && problem.detail === shared,
    ),
  );
  assert.equal(
    problems.some((problem) => problem.path === '/en/about-us/' && problem.reason === 'duplicate-title'),
    false,
  );
  assert.equal(
    problems.some((problem) => problem.path === '/loppkalender/' && problem.reason === 'duplicate-title'),
    false,
  );
});

test('race detail paths are excluded from locale-wide duplicate title scans', () => {
  const folders = new Set(['loppsidor', 'race-pages']);
  assert.equal(isRaceDetailIndexPath('/loppsidor/foo/', folders), true);
  assert.equal(isRaceDetailIndexPath('/en/race-pages/foo/', folders), true);
  assert.equal(isRaceDetailIndexPath('/loppkalender/', folders), false);
  const shared = 'Samma titel 2027';
  const problems = findListHeadingProblems(
    [
      { path: '/loppsidor/a/', title: shared, h1: 'A', listPage: false },
      { path: '/loppsidor/b/', title: shared, h1: 'B', listPage: false },
    ],
    { racePageFolders: folders },
  );
  assert.equal(problems.some((problem) => problem.reason === 'duplicate-title'), false);
});

test('list pages fail when their title matches an indexable non-list page', () => {
  const clash = 'Populärt kalendernamn | Loppkartan';
  const problems = findListHeadingProblems([
    { path: '/static-hub/', title: clash, h1: 'Populärt kalendernamn', listPage: false },
    {
      path: '/loppkalender/foo/',
      title: clash,
      h1: 'Lopp i Foo',
      listPage: true,
    },
  ]);
  assert.ok(
    problems.some(
      (problem) =>
        problem.path === '/loppkalender/foo/' &&
        problem.reason === 'duplicate-title' &&
        problem.detail.includes('/static-hub/'),
    ),
  );
});
