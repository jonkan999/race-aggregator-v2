import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeQualifiedCitiesFromParsed,
  qualifiedCitiesEntriesFromParsed,
} from '../src/lib/qualifiedCitiesParse.js';

test('qualifiedCitiesEntriesFromParsed accepts canonical cities wrapper', () => {
  const parsed = {
    cities: [{ name: 'Wien', original_name: 'Vienna', nearby_race_count: 3 }],
  };
  assert.equal(qualifiedCitiesEntriesFromParsed(parsed).length, 1);
});

test('qualifiedCitiesEntriesFromParsed accepts bare array exports', () => {
  const parsed = [{ name: 'Ljubljana', original_name: 'Ljubljana', eligible_races: 18 }];
  assert.equal(qualifiedCitiesEntriesFromParsed(parsed).length, 1);
});

test('normalizeQualifiedCitiesFromParsed maps eligible_races to nearbyRaceCount', () => {
  const cities = normalizeQualifiedCitiesFromParsed([
    { name: 'Ljubljana', original_name: 'Ljubljana', eligible_races: 18 },
  ]);
  assert.equal(cities[0].label, 'Ljubljana');
  assert.equal(cities[0].nearbyRaceCount, 18);
  assert.ok(cities[0].aliases.includes('Ljubljana'));
});