import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findRaceTypeKeyBySlug,
  getBrowseTypePageHref,
  getCategoryTypePageHref,
  nativeRaceTypeSlugSource,
  raceTypeSlug,
} from '../src/lib/raceBrowse.ts';

const baseContent = {
  county_label_text: 'Wszystkie województwa',
  race_list_name: 'kalendarz-biegowy',
  browse_by_category: { button: 'przegladaj' },
  type_options: {
    road: 'Bieg uliczny',
    trail: 'Bieg trailowy',
  },
};

test('race type slug uses type_options label when type_slug_source is omitted', () => {
  assert.equal(raceTypeSlug('pl', 'native', baseContent, 'trail'), 'bieg-trailowy');
  assert.equal(nativeRaceTypeSlugSource(baseContent, 'trail'), 'Bieg trailowy');
  assert.equal(
    getBrowseTypePageHref({
      countryCode: 'pl',
      locale: 'native',
      content: baseContent,
      raceTypeKey: 'trail',
    }),
    '/kalendarz-biegowy/wszystkie-wojewodztwa/bieg-trailowy/',
  );
});

test('race type slug prefers type_slug_source for native URLs while labels stay on type_options', () => {
  const content = {
    ...baseContent,
    type_options: {
      ...baseContent.type_options,
      trail: 'Biegi górskie i trailowe',
    },
    type_slug_source: {
      trail: 'Bieg trailowy',
    },
  };

  assert.equal(raceTypeSlug('pl', 'native', content, 'trail'), 'bieg-trailowy');
  assert.equal(nativeRaceTypeSlugSource(content, 'trail'), 'Bieg trailowy');
  assert.equal(findRaceTypeKeyBySlug('pl', 'native', content, 'bieg-trailowy'), 'trail');
  assert.equal(
    getBrowseTypePageHref({
      countryCode: 'pl',
      locale: 'native',
      content,
      raceTypeKey: 'trail',
    }),
    '/kalendarz-biegowy/wszystkie-wojewodztwa/bieg-trailowy/',
  );
  assert.equal(
    getCategoryTypePageHref({
      countryCode: 'pl',
      locale: 'native',
      content,
      categorySlug: 'polmaraton',
      raceTypeKey: 'trail',
    }),
    '/kalendarz-biegowy/wszystkie-wojewodztwa/bieg-trailowy/polmaraton/',
  );
});

test('english race type slugs ignore type_slug_source', () => {
  const content = {
    ...baseContent,
    type_options: {
      ...baseContent.type_options,
      trail: 'Biegi górskie i trailowe',
    },
    type_slug_source: {
      trail: 'Bieg trailowy',
    },
    county_label_text: 'All regions',
    race_list_name: 'race-calendar',
    browse_by_category: { button: 'browse' },
  };

  assert.equal(raceTypeSlug('pl', 'en', content, 'trail'), 'trail');
  assert.equal(findRaceTypeKeyBySlug('pl', 'en', content, 'trail'), 'trail');
});