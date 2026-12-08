import assert from 'node:assert/strict';
import test from 'node:test';
import { isFeaturedBlocked } from '../src/lib/featuredRace.js';

test('race of the week skips a race whose description was organizer correspondence', () => {
  assert.equal(isFeaturedBlocked({ payload: { featured_blocked: true } }), true);
  assert.equal(isFeaturedBlocked({ payload: { featured_blocked: false } }), false);
  assert.equal(isFeaturedBlocked({ payload: { description: 'Kontakt: race@club.example' } }), false);
  assert.equal(isFeaturedBlocked({}), false);
});
