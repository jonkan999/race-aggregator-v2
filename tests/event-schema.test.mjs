import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEventSchema, eventStatusFor, publishedDateStatus, startTimeToIso } from '../src/lib/eventSchema.js';
import { parsePriceRange, truncateAtWord } from '../src/lib/seoMeta.js';
import { formatRaceDateEntries } from '../src/lib/raceDetail.ts';

const base = {
  name: 'Testloppet',
  description: 'Ett lopp.',
  startIso: '2027-05-16',
  locationName: 'Adelsö',
  locality: 'Adelsö',
  region: 'Uppsala',
  countryCode: 'SE',
  currency: 'SEK',
  url: 'https://loppkartan.se/loppsidor/test/',
  todayIso: '2026-12-08',
};

test('event schema carries geo, address, status and absolute url', () => {
  const schema = buildEventSchema({ ...base, latitude: 59.37, longitude: 17.52 });
  assert.equal(schema['@type'], 'Event');
  assert.equal(schema.eventStatus, 'https://schema.org/EventScheduled');
  assert.equal(schema.location['@type'], 'Place');
  assert.equal(schema.location.address['@type'], 'PostalAddress');
  assert.deepEqual(schema.location.geo, { '@type': 'GeoCoordinates', latitude: 59.37, longitude: 17.52 });
  assert.equal(schema.location.address.addressCountry, 'SE');
  assert.equal(schema.url, base.url);
});

test('geo is omitted when coordinates are missing or invalid', () => {
  const schema = buildEventSchema({ ...base, latitude: null, longitude: 'x' });
  assert.equal(schema.location.geo, undefined);
});

test('estimated dates emit no Event', () => {
  assert.equal(buildEventSchema({ ...base, isEstimated: true }), null);
  assert.equal(buildEventSchema({ ...base, dateStatus: 'estimated' }), null);
  assert.equal(eventStatusFor({ isEstimated: false }), 'https://schema.org/EventScheduled');
  assert.equal(eventStatusFor({ isEstimated: true }), null);
  assert.equal(publishedDateStatus({ isEstimated: true, dateStatus: 'confirmed' }), 'estimated');
  assert.equal(publishedDateStatus({ dateStatus: 'confirmed' }), 'confirmed');
});

test('cancelled and postponed editions keep the original date and a real status', () => {
  const cancelled = buildEventSchema({
    ...base,
    dateStatus: 'cancelled',
    priceRange: '250',
    registrationUrl: 'https://signup.example/race',
  });
  assert.equal(cancelled.eventStatus, 'https://schema.org/EventCancelled');
  assert.equal(cancelled.startDate, '2027-05-16');
  assert.equal(cancelled.offers, undefined);
  assert.equal(publishedDateStatus({ dateStatus: 'canceled' }), 'cancelled');

  const postponed = buildEventSchema({ ...base, dateStatus: 'postponed' });
  assert.equal(postponed.eventStatus, 'https://schema.org/EventPostponed');
  assert.equal(postponed.startDate, '2027-05-16');
  assert.equal(postponed.offers, undefined);
});

test('a confirmed date with no start date is not an Event', () => {
  assert.equal(buildEventSchema({ ...base, startIso: '' }), null);
});

test('time of day is merged into startDate when valid', () => {
  assert.equal(startTimeToIso('09:30'), '09:30:00');
  assert.equal(startTimeToIso('soon'), null);
  assert.equal(buildEventSchema({ ...base, startTime: '9.30' }).startDate, '2027-05-16T09:30:00');
  assert.equal(buildEventSchema({ ...base, startTime: 'soon' }).startDate, '2027-05-16');
});

test('offers use a real price or the registration URL and never a prose price', () => {
  const tiers = buildEventSchema({
    ...base,
    registrationUrl: 'https://signup.example/race',
    priceTiers: [{
      distance: '10 km',
      tiers: [{ price: '350 kr', deadlineIso: '2027-04-01', description: 'Early' }],
    }],
    listedSinceIso: '2026-01-15',
  });
  assert.equal(tiers.offers.length, 1);
  assert.equal(tiers.offers[0]['@type'], 'Offer');
  assert.equal(tiers.offers[0].price, 350);
  assert.equal(tiers.offers[0].priceCurrency, 'SEK');
  assert.equal(tiers.offers[0].url, 'https://signup.example/race');
  assert.equal(tiers.offers[0].availability, 'https://schema.org/InStock');

  const range = buildEventSchema({ ...base, priceRange: '100-2000' });
  assert.equal(range.offers[0].price, 100);
  assert.equal(range.offers[0].priceCurrency, 'SEK');
  assert.equal(range.offers[0].url, undefined);

  const registrationOnly = buildEventSchema({
    ...base,
    registrationUrl: 'https://signup.example/race',
    priceRange: 'Se hemsidan för aktuell prisinformation och rabatter vid tidig anmälan',
  });
  assert.deepEqual(registrationOnly.offers, [{ '@type': 'Offer', url: 'https://signup.example/race' }]);

  const prose = buildEventSchema({
    ...base,
    priceRange: 'Se hemsidan för aktuell prisinformation och rabatter vid tidig anmälan',
  });
  assert.equal(prose.offers, undefined);

  const closed = buildEventSchema({
    ...base,
    registrationUrl: 'https://signup.example/race',
    priceRange: '300',
    registrationCloseIso: '2026-01-01',
  });
  assert.equal(closed.offers, undefined);
});

test('organizer images are kept and stock fallbacks are not', () => {
  const schema = buildEventSchema({
    ...base,
    images: [
      'https://loppkartan.se/common_images/road-1-optimized.webp',
      'https://storage.googleapis.com/bucket/organizer.jpg',
      '/common_images/trail-2-optimized.webp',
    ],
  });
  assert.deepEqual(schema.image, ['https://storage.googleapis.com/bucket/organizer.jpg']);
});

test('a future confirmed date stays an Event when another date is only an estimate', () => {
  const entries = formatRaceDateEntries(
    [['20261220', '20261220'], ['20271220', '20271220']],
    ['20271220'],
    'confirmed',
    'sv',
  );
  const upcoming = entries.find((entry) => entry.startIso === '2026-12-20');
  const later = entries.find((entry) => entry.startIso === '2027-12-20');
  assert.equal(upcoming.isEstimated, false);
  assert.equal(later.isEstimated, true);
  const schema = buildEventSchema({
    ...base,
    startIso: upcoming.startIso,
    isEstimated: upcoming.isEstimated,
    dateStatus: 'confirmed',
  });
  assert.equal(schema.eventStatus, 'https://schema.org/EventScheduled');
  assert.equal(schema.startDate, '2026-12-20');
});

test('an estimated next edition stays unmarked even when the date is in the future', () => {
  const entries = formatRaceDateEntries([['20270529', '20270529']], true, 'estimated', 'sv');
  assert.equal(entries[0].isEstimated, true);
  assert.equal(buildEventSchema({ ...base, startIso: '2027-05-29', isEstimated: true, dateStatus: 'estimated' }), null);
});

test('truncateAtWord prefers a sentence boundary and never cuts mid-word', () => {
  const text = 'Ett nytt ultratraillopp på Adelsö den 16 maj 2027. Adelsö är en av Mälaröarna i utkanten av Stockholm och banan går genom skog.';
  const cut = truncateAtWord(text, 100);
  assert.ok(cut.length <= 100);
  assert.ok(/[.!?…]$/.test(cut) || !text.slice(cut.length).startsWith(cut.slice(-1)));
  assert.ok(text.startsWith(cut.replace(/…$/, '').trim()));
});

test('parsePriceRange reads simple price strings only', () => {
  assert.deepEqual(parsePriceRange('100-2000'), { low: 100, high: 2000 });
  assert.deepEqual(parsePriceRange('300'), { low: 300, high: 300 });
  assert.equal(parsePriceRange('Se hemsidan för aktuell prisinformation och rabatter vid tidig anmälan'), null);
});
