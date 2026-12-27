import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { loadIndexYaml } from '../src/lib/content.ts';
import { getRaceDetailFields, raceDetailParagraphs, raceDetailRichBlocks } from '../src/lib/raceDetail.ts';
import { raceTranslations } from '../scripts/lib/race-rows.mjs';

test('collector overflow lists become unordered list blocks', () => {
  assert.deepEqual(
    raceDetailRichBlocks('The course stays on forest roads.\n\n- Aid station at 5 km\n- Bag drop from 08:00'),
    [
      { type: 'paragraph', text: 'The course stays on forest roads.' },
      { type: 'list', ordered: false, items: ['Aid station at 5 km', 'Bag drop from 08:00'] },
    ],
  );
});

test('blank lines between list items still form one list', () => {
  assert.deepEqual(
    raceDetailRichBlocks('- Aid station at 5 km\n\n- Bag drop from 08:00\n\nBring a cup.'),
    [
      { type: 'list', ordered: false, items: ['Aid station at 5 km', 'Bag drop from 08:00'] },
      { type: 'paragraph', text: 'Bring a cup.' },
    ],
  );
});

test('bullet and numbered markers from organizer copy become real lists', () => {
  assert.deepEqual(
    raceDetailRichBlocks(
      'Registracijos mokestis:\n• Pirmiesiems 100 dalyvių – 80 €.\n• Kitiems 50 dalyvių – 90 €.\n\n1. Collect bib\n2. Start at 10:00',
    ),
    [
      { type: 'paragraph', text: 'Registracijos mokestis:' },
      {
        type: 'list',
        ordered: false,
        items: ['Pirmiesiems 100 dalyvių – 80 €.', 'Kitiems 50 dalyvių – 90 €.'],
      },
      { type: 'list', ordered: true, start: 1, items: ['Collect bib', 'Start at 10:00'] },
    ],
  );
});

test('existing plain-text additional keeps paragraph breaks and single newlines', () => {
  const additional =
    'Start på Kungsbackas torg i centrala Kungsbacka\nKvartsmaran 12:00\nHalvmaran 13:00\n\nDam/herrklass';
  assert.deepEqual(raceDetailRichBlocks(additional), [
    {
      type: 'paragraph',
      text: 'Start på Kungsbackas torg i centrala Kungsbacka\nKvartsmaran 12:00\nHalvmaran 13:00',
    },
    { type: 'paragraph', text: 'Dam/herrklass' },
  ]);
  assert.deepEqual(raceDetailParagraphs(additional), [
    'Start på Kungsbackas torg i centrala Kungsbacka\nKvartsmaran 12:00\nHalvmaran 13:00',
    'Dam/herrklass',
  ]);
});

test('clock times and decimal distances are not treated as numbered lists', () => {
  assert.deepEqual(raceDetailRichBlocks('10:00 – Start 5 km\n1.5 km kids race'), [
    { type: 'paragraph', text: '10:00 – Start 5 km\n1.5 km kids race' },
  ]);
});

test('HTML in additional stays plain text for later escaped rendering', () => {
  const injected = 'Notes\n\n- Safe item\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>';
  assert.deepEqual(raceDetailRichBlocks(injected), [
    { type: 'paragraph', text: 'Notes' },
    { type: 'list', ordered: false, items: ['Safe item'] },
    { type: 'paragraph', text: '<script>alert(1)</script>\n<img src=x onerror=alert(1)>' },
  ]);
});

test('native and English detail fields keep additional newlines from translations', () => {
  const additionalNative =
    'Data: 2027 m. rugsėjo 18 d.\nStartas: 10:00 val.\n\n• Pirmiesiems 100 dalyvių – 80 €.\n• Kitiems 50 dalyvių – 90 €.';
  const additionalEnglish =
    'Date: September 18, 2027\nStart: 10:00\n\n• First 100 participants – €80.\n• Next 50 participants – €90.';
  const row = {
    id: '1',
    domain_name: 'chili_backyard_ultra',
    county: 'Kauno apskritis',
    race_type: 'backyard',
    origin_country: 'lt',
    race_dates: [['20270918', '20270918']],
    latitude: null,
    longitude: null,
    distance_m: [],
    website: null,
    payload: {
      additional: additionalNative,
    },
    race_translations: [
      {
        locale: 'lt',
        name: 'CHILI Backyard Ultra',
        type_local: 'Backyard Ultra',
        distance_verbose: 'Backyard Ultra',
        description: 'Native description',
        additional: additionalNative,
        course_highlights: [],
      },
      {
        locale: 'en',
        name: 'CHILI Backyard Ultra',
        type_local: 'Backyard Ultra',
        distance_verbose: 'Backyard Ultra',
        description: 'English description',
        additional: additionalEnglish,
        course_highlights: [],
      },
    ],
  };

  const native = getRaceDetailFields(row, loadIndexYaml('lt', 'native'), 'native');
  const english = getRaceDetailFields(row, loadIndexYaml('lt', 'en'), 'en');
  assert.equal(native.additionalInfo, additionalNative);
  assert.equal(english.additionalInfo, additionalEnglish);
  assert.equal(raceDetailRichBlocks(native.additionalInfo).at(-1)?.type, 'list');
  assert.equal(raceDetailRichBlocks(english.additionalInfo).at(-1)?.type, 'list');
});

test('race detail additional rendering interpolates text instead of injecting HTML', () => {
  const source = fs.readFileSync(new URL('../src/components/RaceDetailPage.astro', import.meta.url), 'utf8');
  assert.match(source, /<p>\{block\.text\}<\/p>/);
  assert.match(source, /<li>\{item\}<\/li>/);
  assert.equal(source.includes('set:html={block'), false);
  assert.equal(source.includes('set:html={item'), false);
});

test('seed translation mapping preserves additional newlines and list markers', () => {
  const additional = 'The course stays on forest roads.\n\n- Aid station at 5 km\n- Bag drop from 08:00';
  const [native, english] = raceTranslations(
    { additional },
    { additional: 'English overflow.\n\n- Aid station at 5 km' },
    'en',
  );
  assert.equal(native.additional, additional);
  assert.equal(english.additional, 'English overflow.\n\n- Aid station at 5 km');
});
