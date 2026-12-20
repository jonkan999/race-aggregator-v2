import assert from 'node:assert/strict';
import test from 'node:test';
import { getBrowseTypePageHref } from '../src/lib/raceBrowse.ts';

const plCalendarStub = {
  page_name: 'BiegajPL',
  race_list_name: 'Kalendarz biegów',
  county_label_text: 'Wszystkie województwa',
  browse_by_category: { button: 'Przeglądaj według kategorii' },
  type_options: {
    road: 'Bieg uliczny',
    trail: 'Biegi górskie i trailowe',
  },
  type_slug_source: {
    trail: 'Bieg trailowy',
  },
};

test('native race type slug uses type_slug_source when display label differs', () => {
  const href = getBrowseTypePageHref({
    countryCode: 'pl',
    locale: 'native',
    content: plCalendarStub,
    raceTypeKey: 'trail',
  });
  assert.match(href, /\/bieg-trailowy\/$/);
  assert.doesNotMatch(href, /biegi-gorskie/);
});

test('English race type slug still uses canonical key', () => {
  const href = getBrowseTypePageHref({
    countryCode: 'pl',
    locale: 'en',
    content: plCalendarStub,
    raceTypeKey: 'trail',
  });
  assert.match(href, /\/trail\/$/);
});