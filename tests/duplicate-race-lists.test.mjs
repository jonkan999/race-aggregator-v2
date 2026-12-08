import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  DUPLICATE_RACE_LIST_THRESHOLD,
  findDuplicateRaceLists,
  jaccardSimilarity,
  redirectDestinationMap,
} from '../scripts/lib/duplicate-race-lists.mjs';

const ids = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

test('Jaccard is 1 for the same set and 0.9 at the duplicate threshold', () => {
  assert.equal(jaccardSimilarity(['a', 'b'], ['b', 'a', 'a']), 1);
  assert.equal(jaccardSimilarity([], ['a']), 0);
  const left = ids('r', 10);
  const right = [...left.slice(0, 9), 'other'];
  assert.ok(Math.abs(jaccardSimilarity(left, right) - 9 / 11) < 1e-12);
  assert.equal(DUPLICATE_RACE_LIST_THRESHOLD, 0.9);
});

test('duplicate guard fails at 0.9 and passes just below, within one locale', () => {
  const shared = ids('r', 19);
  const pages = [
    { locale: 'native', path: '/calendar/maraton/', raceIds: [...shared, 'only-a'] },
    { locale: 'native', path: '/calendar/marathon/', raceIds: [...shared, 'only-b'] },
    { locale: 'en', path: '/en/calendar/marathon/', raceIds: [...shared, 'only-a'] },
  ];
  const duplicates = findDuplicateRaceLists(pages);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].left, '/calendar/maraton/');
  assert.equal(duplicates[0].right, '/calendar/marathon/');
  assert.ok(duplicates[0].similarity >= 0.9);
  assert.ok(duplicates[0].similarity < 1);

  const below = findDuplicateRaceLists([
    { locale: 'native', path: '/a/', raceIds: [...ids('r', 18), 'x', 'y'] },
    { locale: 'native', path: '/b/', raceIds: [...ids('r', 18), 'p', 'q'] },
  ]);
  assert.deepEqual(below, []);
});

test('a redirect, a canonical, or the allowlist keeps a near-duplicate pair', () => {
  const raceIds = ids('r', 5);
  const pages = [
    { locale: 'native', path: '/calendar/marathon/', raceIds },
    { locale: 'native', path: '/calendar/maraton/', raceIds },
    { locale: 'native', path: '/calendar/half-marathon/', raceIds: ids('h', 4), canonicalPath: '/calendar/halvmaraton/' },
    { locale: 'native', path: '/calendar/halvmaraton/', raceIds: ids('h', 4) },
    { locale: 'native', path: '/calendar/oslo/', raceIds: ids('c', 6) },
    { locale: 'native', path: '/calendar/oslo-city/', raceIds: ids('c', 6) },
  ];
  const redirectTo = redirectDestinationMap([
    {
      source: '/calendar/marathon/:path*',
      destination: '/calendar/maraton/:path*',
      permanent: true,
    },
    {
      source: '/calendar/:slug(half-marathon|marathon)/:path*',
      destination: '/calendar/other/:path*',
      permanent: true,
    },
  ]);
  assert.equal(redirectTo.get('/calendar/marathon/'), '/calendar/maraton/');

  const kept = findDuplicateRaceLists(pages, {
    redirectTo: redirectDestinationMap([
      { source: '/calendar/marathon/:path*', destination: '/calendar/maraton/:path*', permanent: true },
    ]),
    allowlist: [{ locale: 'native', paths: ['/calendar/oslo-city/', '/calendar/oslo/'] }],
  });
  assert.deepEqual(kept, []);
});

test('Norway synonym calendars are merged, not allowlisted', () => {
  const allow = JSON.parse(fs.readFileSync('config/duplicate-race-list-allowlist.json', 'utf8'));
  assert.equal(allow.pairs.some((pair) => pair.market === 'no'), false);
  const joined = JSON.stringify(allow);
  assert.equal(joined.includes('halvmaraton'), false);
  assert.equal(joined.includes('/marathon/'), false);
});
