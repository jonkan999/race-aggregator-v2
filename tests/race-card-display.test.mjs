import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDistanceSegment } from '../src/lib/raceCardDisplay.ts';

test('formats whole-kilometer meter distances as km', () => {
  assert.equal(formatDistanceSegment('3000 meter', undefined), '3 km');
  assert.equal(formatDistanceSegment('5000 metres', undefined), '5 km');
  assert.equal(formatDistanceSegment('1500 meter', undefined), '1500 meter');
});

test('YAML verbose mapping still applies after meter normalization', () => {
  assert.equal(
    formatDistanceSegment('Half Marathon', { 'half marathon': 'Half Marathon' }),
    'Half Marathon',
  );
});