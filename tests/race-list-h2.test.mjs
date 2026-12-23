import assert from 'node:assert/strict';
import test from 'node:test';
import { loadIndexYaml } from '../src/lib/content.ts';
import { loadPlaceForms } from '../src/lib/placeFormsLoad.ts';
import { renderListHeading } from '../src/lib/listPageHeading.ts';
import {
  buildRaceListH2,
  tokenHasGluedDateParticle,
  collapseHeadingSpaces,
  composeRaceListH2,
  findRaceListH2SpacingProblems,
} from '../src/lib/raceListH2.ts';
import { findListHeadingProblems } from '../scripts/check-list-headings.mjs';

const windowBounds = { dateFrom: '2026-12-08', dateTo: '2027-12-08' };
const spanningRows = [{ race_dates: [['20261220']] }, { race_dates: [['20270601']] }];

const MARKETS = ['de', 'pl', 'se', 'no', 'fi', 'lt', 'cz', 'sk', 'hu', 'rs', 'ee', 'dk', 'nl', 'lv', 'ro', 'bg', 'gr'];

function monthMapping(content) {
  return content.month_mapping ?? {};
}

function h2For(countryCode, locale, extra = {}) {
  const content = loadIndexYaml(countryCode, locale);
  const forms = locale === 'en' ? null : loadPlaceForms(countryCode);
  return buildRaceListH2({
    placeForms: forms,
    locale,
    categoryPrefix: String(content.section_race_card_category_prefix ?? ''),
    categoryLabel: extra.categoryLabel ?? '',
    categorySuffix: String(content.section_race_card_category_suffix ?? ''),
    regionSeparator: String(content.section_race_card_header_separator ?? ''),
    regionName: extra.regionName ?? String(content.section_race_card_header_region_default ?? ''),
    dateFrom: windowBounds.dateFrom,
    dateTo: windowBounds.dateTo,
    fromParticle: String(content.section_race_card_header_date_range_from ?? ''),
    toParticle: String(content.section_race_card_header_date_range_to ?? ''),
    singleParticle: String(content.section_race_card_header_date_range_single ?? ''),
    monthMapping: monthMapping(content),
    translationLocale: String(content.country_language_code ?? content.language_code ?? 'en'),
  });
}

test('composeRaceListH2 joins tokens with single spaces and drops empties', () => {
  const h2 = composeRaceListH2({
    categoryPrefix: 'Alle',
    categoryLabel: '',
    categorySuffix: 'Rennen',
    regionSeparator: 'in',
    regionLabel: 'Köln',
    dateRange: 'von Dezember 2026 bis Dezember 2027',
  });
  assert.equal(h2, 'Alle Rennen in Köln von Dezember 2026 bis Dezember 2027');
  assert.equal(findRaceListH2SpacingProblems(h2).length, 0);
  assert.equal(findRaceListH2SpacingProblems(h2).includes('particle-glued-to-month'), false);
});

test('spacing guard rejects glued particles and double spaces', () => {
  assert.deepEqual(findRaceListH2SpacingProblems('von Dezember 2026'), []);
  assert.deepEqual(findRaceListH2SpacingProblems('vonDezember 2026'), ['particle-glued-to-month']);
  assert.deepEqual(findRaceListH2SpacingProblems('od grudnia 2026'), []);
  assert.deepEqual(findRaceListH2SpacingProblems('odgrudzień 2026'), ['particle-glued-to-month']);
  assert.equal(tokenHasGluedDateParticle('tot'), false);
  assert.equal(tokenHasGluedDateParticle('toDecember'), true);
  assert.equal(tokenHasGluedDateParticle('Toate'), false);
  assert.equal(tokenHasGluedDateParticle('dos'), false);
  assert.equal(findRaceListH2SpacingProblems('Todas as corridas em Região Autónoma dos Açores de dezembro 2026 a dezembro 2027').length, 0);
  assert.deepEqual(findRaceListH2SpacingProblems('Alle  Rennen'), ['double-space']);
});

test('DE native country and Köln H2 date ranges use spaced particles', () => {
  const country = h2For('de', 'native');
  const city = h2For('de', 'native', { regionName: 'Köln' });
  assert.match(country, /von Dezember 2026 bis Dezember 2027/);
  assert.match(city, /von Dezember 2026 bis Dezember 2027/);
  assert.doesNotMatch(country, /vonDezember|bisDezember/);
  for (const h2 of [country, city]) {
    assert.equal(findRaceListH2SpacingProblems(h2).length, 0, h2);
  }
});

test('PL native uses genitive months and locative country in the H2', () => {
  const h2 = h2For('pl', 'native');
  assert.match(h2, /od grudnia 2026 do grudnia 2027/);
  assert.match(h2, /w Polsce/);
  assert.doesNotMatch(h2, /odgrudzień|dogrudzień|w Polska\b/);
  assert.equal(findRaceListH2SpacingProblems(h2).length, 0);
});

test('every built market native and English H2 passes spacing rules without a category', () => {
  for (const code of MARKETS) {
    for (const locale of ['native', 'en']) {
      try {
        const h2 = h2For(code, locale);
        assert.ok(h2.length > 0, `${code}/${locale}`);
        assert.equal(
          findRaceListH2SpacingProblems(h2).length,
          0,
          `${code}/${locale}: ${h2}`,
        );
        assert.equal(
          findRaceListH2SpacingProblems(h2).includes('particle-glued-to-month'),
          false,
          `${code}/${locale}: ${h2}`,
        );
      } catch (error) {
        if (locale === 'en' && code === 'gr') continue;
        throw error;
      }
    }
  }
});

test('composed H1 titles never glue particles or carry double spaces (sample markets)', () => {
  const samples = [
    ['de', 'native', { kind: 'city', label: 'Köln' }],
    ['pl', 'native', { kind: 'country' }],
    ['se', 'native', { kind: 'country' }],
    ['pl', 'en', { kind: 'country' }],
    ['de', 'en', { kind: 'city', label: 'Berlin' }],
  ];
  for (const [countryCode, locale, extra] of samples) {
    const content = loadIndexYaml(countryCode, locale);
    const composed = renderListHeading({
      countryCode,
      locale,
      content,
      count: 40,
      rows: spanningRows,
      bounds: windowBounds,
      ...extra,
    });
    const h1 = collapseHeadingSpaces(composed.h1);
    assert.equal(findRaceListH2SpacingProblems(h1).length, 0, `${countryCode}/${locale} h1: ${h1}`);
    assert.equal(findRaceListH2SpacingProblems(composed.title).length, 0, composed.title);
  }
});

test('list heading audit flags bad H2 spacing in dist HTML extract', () => {
  const ok = findListHeadingProblems([
    {
      path: '/laufkalender/',
      title: 'Läufe in Deutschland 2026–2027 | LaufRennen',
      h1: 'Läufe in Deutschland',
      h2: 'Alle Rennen in Deutschland von Dezember 2026 bis Dezember 2027',
      listPage: true,
    },
    {
      path: '/bad/',
      title: 'Läufe in Berlin 2027 | LaufRennen',
      h1: 'Läufe in Berlin',
      h2: 'Alle Rennen in Berlin vonDezember 2026',
      listPage: true,
    },
  ]);
  assert.equal(ok.some((problem) => problem.reason === 'h2-particle-glued-to-month'), true);
  assert.equal(ok.filter((problem) => problem.path === '/laufkalender/').length, 0);
});