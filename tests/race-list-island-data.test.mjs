import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LIST_DESCRIPTION_EXCERPT_CHARS } from '../src/lib/raceListRpcContract.js';
import { shouldFetchLocalDataset } from '../src/lib/raceListIslandClient.js';
import {
  ISLAND_LOCAL_ROWS_INLINE_MAX_BYTES,
  orderIslandRowsForDefaultWindow,
  prepareLocalDataset,
  toIslandListRow,
  toIslandListRows,
} from '../src/lib/raceListIslandData.js';

test('toIslandListRow keeps list-card fields and drops the rest of the race document', () => {
  const description = 'A'.repeat(LIST_DESCRIPTION_EXCERPT_CHARS + 80);
  const row = toIslandListRow({
    id: '1',
    domain_name: 'test-race',
    county: 'Oslo',
    race_type: 'road',
    origin_country: 'no',
    race_dates: [['20260601', '20260601']],
    latitude: 59.9,
    longitude: 10.7,
    distance_m: [],
    website: 'https://example.no',
    payload: {
      images: [
        { url: 'https://img.example/a.jpg', alt_text: 'Start', pipeline_log: 'drop' },
        { url: 'https://img.example/b.jpg' },
      ],
      supplied_images: ['big'],
      supplied_at: '2026-01-01',
      supplied_ids: ['abc'],
      nearest_city: 'Oslo',
      nearby_cities: ['Bærum'],
      location: 'Oslo, Norway',
      description,
      distances: ['10 km'],
      pipeline_log: 'secret',
      website_emails_found: ['x@example.com'],
      nearby_foreign_cities: [{ name: 'dropped' }],
    },
    race_translations: [
      {
        locale: 'no',
        name: 'Testrøpet',
        type_local: 'Gateløp',
        distance_verbose: '10 km',
        description,
        additional: 'dropped',
        course_highlights: ['dropped'],
      },
    ],
  });

  assert.equal(row.payload.pipeline_log, undefined);
  assert.equal(row.payload.nearby_foreign_cities, undefined);
  assert.equal(row.payload.website_emails_found, undefined);
  assert.equal(row.payload.description.length, LIST_DESCRIPTION_EXCERPT_CHARS);
  assert.equal(row.race_translations[0].description.length, LIST_DESCRIPTION_EXCERPT_CHARS);
  assert.equal(row.race_translations[0].additional, undefined);
  assert.deepEqual(row.payload.images, [{ url: 'https://img.example/a.jpg', alt_text: 'Start' }]);
  assert.equal(row.payload.supplied_images, true);
  assert.equal(row.payload.nearest_city, 'Oslo');
  assert.deepEqual(row.distance_m, [10000]);
});

test('prepareLocalDataset inlines a small set and publishes a large set', () => {
  const previous = process.env.RACE_LIST_DATASET_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), 'race-list-datasets-'));
  process.env.RACE_LIST_DATASET_DIR = dir;
  try {
    const small = prepareLocalDataset([
      { id: '1', domain_name: 'one', payload: { description: 'short' }, race_translations: [] },
    ]);
    assert.equal(small.localRowsUrl, undefined);
    assert.equal(small.localRows.length, 1);
    assert.ok(Buffer.byteLength(JSON.stringify(small.slimRows)) <= ISLAND_LOCAL_ROWS_INLINE_MAX_BYTES);

    const fat = Array.from({ length: 40 }, (_, index) => ({
      id: String(index),
      domain_name: `race-${index}`,
      payload: { description: 'x'.repeat(500), nearby_foreign_cities: [{ name: 'drop' }] },
      race_translations: [{ locale: 'de', name: `Rennen ${index}`, description: 'y'.repeat(500) }],
    }));
    const large = prepareLocalDataset(fat, { inlineMaxBytes: 2000 });
    assert.equal(large.localRows, undefined);
    assert.match(large.localRowsUrl, /^\/race-list-data\/[0-9a-f]{20}\.json$/);
    const file = path.join(dir, large.localRowsUrl.slice('/race-list-data/'.length));
    const published = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(published.length, 40);
    assert.equal(published[0].payload.nearby_foreign_cities, undefined);
    assert.equal(published[0].payload.description.length, LIST_DESCRIPTION_EXCERPT_CHARS);

    const again = prepareLocalDataset(fat, { inlineMaxBytes: 2000 });
    assert.equal(again.localRowsUrl, large.localRowsUrl);
  } finally {
    if (previous == null) delete process.env.RACE_LIST_DATASET_DIR;
    else process.env.RACE_LIST_DATASET_DIR = previous;
  }
});

test('page 1 follows the island default date window', () => {
  const now = new Date(2026, 11, 8);
  const rows = orderIslandRowsForDefaultWindow(
    [
      { domain_name: 'later', race_dates: [['20270601', '20270601']] },
      { domain_name: 'sooner', race_dates: [['20261220', '20261220']] },
      { domain_name: 'past', race_dates: [['20200101', '20200101']] },
      { domain_name: 'too-far', race_dates: [['20280101', '20280101']] },
    ],
    now,
  );
  assert.deepEqual(rows.map((row) => row.domain_name), ['sooner', 'later']);
});

test('the static dataset is fetched only after the visitor leaves the first snapshot', () => {
  assert.equal(
    shouldFetchLocalDataset({
      localRowsUrl: '/race-list-data/abc.json',
      hasInlineRows: false,
      alreadyLoaded: false,
      interactionBeyondSnapshot: false,
    }),
    false,
  );
  assert.equal(
    shouldFetchLocalDataset({
      localRowsUrl: '/race-list-data/abc.json',
      hasInlineRows: false,
      alreadyLoaded: false,
      interactionBeyondSnapshot: true,
    }),
    true,
  );
  assert.equal(
    shouldFetchLocalDataset({
      localRowsUrl: '/race-list-data/abc.json',
      hasInlineRows: true,
      alreadyLoaded: false,
      interactionBeyondSnapshot: true,
    }),
    false,
  );
  assert.equal(toIslandListRows(null).length, 0);
});
