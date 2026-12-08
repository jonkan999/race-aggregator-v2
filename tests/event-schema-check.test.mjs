import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditEventSchema, auditRaceDetailHtml, lintEventForRichResults } from '../scripts/check-event-schema.mjs';

function page({ status, jsonLd }) {
  const scripts = jsonLd
    .map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
    .join('');
  return `<html><head>${scripts}</head><body><section class="race-detail-shell" data-date-status="${status}"></section></body></html>`;
}

const confirmedEvent = {
  '@context': 'https://schema.org',
  '@type': 'Event',
  name: 'Testloppet',
  startDate: '2027-05-16',
  eventStatus: 'https://schema.org/EventScheduled',
  location: { '@type': 'Place', name: 'Adelsö', address: { '@type': 'PostalAddress', addressCountry: 'SE' } },
};

const breadcrumb = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [] };

test('estimated pages may keep breadcrumbs and must not contain an Event', () => {
  const ok = auditRaceDetailHtml(page({ status: 'estimated', jsonLd: [breadcrumb] }));
  assert.deepEqual(ok.failures, []);

  const withEvent = auditRaceDetailHtml(page({
    status: 'estimated',
    jsonLd: [breadcrumb, { ...confirmedEvent, eventStatus: undefined }],
  }));
  assert.equal(withEvent.failures.length, 2);
  assert.match(withEvent.failures[0], /estimated-date page contains Event/);
  assert.match(withEvent.failures[1], /missing eventStatus/);

  const sports = auditRaceDetailHtml(page({
    status: 'estimated',
    jsonLd: [{ '@type': 'SportsEvent', name: 'Guess', eventStatus: 'https://schema.org/EventScheduled' }],
  }));
  assert.match(sports.failures[0], /SportsEvent/);
});

test('every Event on a race page needs eventStatus', () => {
  const ok = auditRaceDetailHtml(page({ status: 'confirmed', jsonLd: [confirmedEvent, breadcrumb] }));
  assert.deepEqual(ok.failures, []);

  const missing = auditRaceDetailHtml(page({
    status: 'confirmed',
    jsonLd: [{ '@type': 'Event', name: 'Testloppet', startDate: '2027-05-16' }],
  }));
  assert.match(missing.failures[0], /missing eventStatus/);

  const bare = auditRaceDetailHtml('<section class="race-detail-shell"></section>');
  assert.match(bare.failures[0], /data-date-status/);
});

test('rich-results linter accepts a complete confirmed event and rejects a stock image', () => {
  const ok = lintEventForRichResults(confirmedEvent);
  assert.deepEqual(ok.errors, []);
  const stock = lintEventForRichResults({
    ...confirmedEvent,
    image: 'https://loppkartan.se/common_images/road-1-optimized.webp',
    offers: { '@type': 'Offer', price: '350', priceCurrency: 'SEK' },
  });
  assert.ok(stock.errors.some((error) => error.includes('organizer image')));
  assert.ok(stock.errors.some((error) => error.includes('price')));
});

test('dist audit ignores calendar pages and fails estimated race pages', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'event-schema-'));
  mkdirSync(path.join(dir, 'loppsidor', 'confirmed'), { recursive: true });
  mkdirSync(path.join(dir, 'loppsidor', 'estimated'), { recursive: true });
  mkdirSync(path.join(dir, 'loppkalender'), { recursive: true });
  writeFileSync(
    path.join(dir, 'loppsidor', 'confirmed', 'index.html'),
    page({ status: 'confirmed', jsonLd: [confirmedEvent] }),
  );
  writeFileSync(
    path.join(dir, 'loppsidor', 'estimated', 'index.html'),
    page({ status: 'estimated', jsonLd: [confirmedEvent, breadcrumb] }),
  );
  writeFileSync(
    path.join(dir, 'loppkalender', 'index.html'),
    '<html><script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"item":{"@type":"SportsEvent"}}]}</script></html>',
  );

  const result = auditEventSchema(dir);
  assert.equal(result.racePages, 2);
  assert.equal(result.estimatedPages, 1);
  assert.equal(result.offenders.length, 1);
  assert.match(result.offenders[0].file, /estimated\/index\.html$/);
});
