import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { missingScopeRaceLinks } from '../src/lib/calendarScopeLinks.js';
import {
  BROAD_SCOPE_RACE_CAP,
  buildCalendarScopeIndex,
  linkedRaceIdsForMarket,
  listNativeScopeQueries,
  loadCalendarScopeRows,
} from '../src/lib/calendarScopeRows.js';
import {
  defaultUpcomingRaceListFilters,
  getRaceListScopeRows,
  getRaceListSnapshot,
} from '../src/lib/raceListSsg.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkAstro(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkAstro(full, out);
    else if (entry.name.endsWith('.astro')) out.push(full);
  }
  return out;
}

test('scope link check requires a visible anchor with the race id and href', () => {
  const html = `
    <a href="/loppsidor/hidden_only/">Hidden card without an id</a>
    <a href="/loppsidor/alpha/" data-race-id="alpha"><span>Alpha</span></a>
    <a href="/en/race-pages/beta/?x=1&amp;y=2" data-race-id="beta">Beta</a>
    <a href="/loppsidor/empty/" data-race-id="empty"></a>
  `;
  const missing = missingScopeRaceLinks(
    [
      { id: 'alpha', href: '/loppsidor/alpha/' },
      { id: 'beta', href: '/en/race-pages/beta/?x=1&y=2' },
      { id: 'empty', href: '/loppsidor/empty/' },
      { id: 'gamma', href: '/loppsidor/gamma/' },
    ],
    html,
  );
  assert.deepEqual(missing, ['empty', 'gamma']);
});

test('calendar pages that render the race island also render the visible scope index', () => {
  const pages = walkAstro(path.join(root, 'src/pages'));
  const islands = pages.filter((file) => readFileSync(file, 'utf8').includes('RaceListPageIsland'));
  assert.ok(islands.length >= 8);
  for (const file of islands) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /RaceScopeLinkIndex/, path.relative(root, file));
    assert.doesNotMatch(source, /visually-hidden/, path.relative(root, file));
  }
  const index = readFileSync(path.join(root, 'src/components/RaceScopeLinkIndex.astro'), 'utf8');
  assert.match(index, /class="race-scope-index"/);
  assert.match(index, /data-race-id=\{item\.id\}/);
  assert.match(index, /content-visibility:\s*auto/);
  assert.match(index, /contain-intrinsic-size/);
  assert.doesNotMatch(index, /client:load|visually-hidden|aria-hidden|display:\s*none|clip:/);
});

test('country scopes keep every upcoming race, not the first page of 20', async () => {
  const filters = defaultUpcomingRaceListFilters();
  for (const code of ['se', 'pl', 'de']) {
    const page = await getRaceListSnapshot(code, filters);
    const scope = await getRaceListScopeRows(code, filters);
    const loaded = await loadCalendarScopeRows({ countryCode: code, locale: 'native', kind: 'country' });
    assert.equal(page.rows.length, Math.min(20, scope.total));
    assert.ok(scope.total > 20, `${code} scope should be larger than one page`);
    assert.equal(page.total, scope.total);
    assert.equal(loaded.length, scope.total);
    assert.deepEqual(
      loaded.map((row) => row.domain_name),
      scope.rows.map((row) => row.domain_name),
    );
  }
});

test('root and county indexes stay within the upcoming-race cap', async () => {
  for (const code of ['se', 'pl', 'de']) {
    const full = await loadCalendarScopeRows({ countryCode: code, locale: 'native', kind: 'country' });
    const index = await buildCalendarScopeIndex({ countryCode: code, locale: 'native', kind: 'country' });
    assert.ok(full.length > BROAD_SCOPE_RACE_CAP, `${code} country scope should exceed the cap`);
    assert.equal(index.rows.length, BROAD_SCOPE_RACE_CAP);
    assert.ok(index.childLinks.length > 0, `${code} root should link to child scopes`);
    assert.ok(index.childLinks.every((link) => link.count > 0 && link.href && link.label));
  }
});

test('every published race is linked from at least one native scope', async () => {
  for (const code of ['se', 'pl']) {
    const published = await loadCalendarScopeRows({ countryCode: code, locale: 'native', kind: 'country' });
    const linked = await linkedRaceIdsForMarket(code);
    const missing = published.map((row) => row.domain_name).filter((id) => !linked.has(id));
    assert.deepEqual(missing, [], `${code} races missing a scope link: ${missing.slice(0, 8).join(', ')}`);
    const queries = await listNativeScopeQueries(code);
    for (const query of queries.filter((entry) => entry.kind === 'neighbor')) {
      const rows = await loadCalendarScopeRows(query);
      const neighborMissing = rows.map((row) => row.domain_name).filter((id) => !linked.has(id));
      assert.deepEqual(neighborMissing, [], `${code} neighbor races missing a scope link`);
    }
  }
});
