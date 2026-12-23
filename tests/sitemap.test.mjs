import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditSitemapDist } from '../scripts/check-sitemap.mjs';
import {
  buildSitemapIndexXml,
  buildUrlsetXml,
  classifySitemapGroup,
  groupSitemapEntries,
  SITEMAP_GROUPS,
  nativeAddRacePath,
  planSitemapEntries,
  readPublishedRoutePaths,
} from '../scripts/lib/sitemap-plan.mjs';
import {
  contentChangedOn,
  displayedDateEntries,
  racePageIsPast,
} from '../src/lib/raceContentChangedAt.mjs';
import yaml from 'js-yaml';

const pl = yaml.load(fs.readFileSync('data/countries/pl/index.yaml', 'utf8'));
const de = yaml.load(fs.readFileSync('data/countries/de/index.yaml', 'utf8'));

const context = {
  nativeRaceFolders: new Set(['loppsidor']),
  englishRaceFolders: new Set(['race-pages']),
  nativeListPath: '/loppkalender/',
  nativeAddRacePath: '/lagg-till-lopp/',
};

test('content_changed_at wins over created_date and supplied_at', () => {
  assert.equal(
    contentChangedOn({ content_changed_at: '20261202', created_date: '20261012', supplied_at: '20261101' }),
    '2026-12-02',
  );
  assert.equal(contentChangedOn({ created_date: '20261012', supplied_at: '20261117' }), '2026-11-17');
  assert.equal(contentChangedOn({ created_date: '20261117', supplied_at: '20260514' }), '2026-11-17');
  assert.equal(contentChangedOn({}), null);
});

test('displayed edition is past only after it has ended', () => {
  const today = '2026-12-08';
  assert.equal(racePageIsPast({ race_dates: [['20250524', '20250524']] }, today), true);
  assert.equal(racePageIsPast({ race_dates: [['20270529', '20270529']], date_status: 'estimated' }, today), false);
  assert.equal(racePageIsPast({ race_dates: [['20261208', '20261208']] }, today), false);
  assert.equal(racePageIsPast({ race_dates: [['20261207', '20261208']] }, today), false);
  assert.equal(
    racePageIsPast({ is_series: true, race_dates: [['20260101', '20260101'], ['20270601', '20270601']] }, today),
    false,
  );
  assert.equal(displayedDateEntries({ race_dates: [] }, today).length, 0);
  assert.equal(racePageIsPast({ race_dates: [] }, today), false);
});

test('sitemap plan splits types, drops past races, and does not use the build day', () => {
  const races = new Map([
    ['future_race', { domain_name: 'future_race', race_dates: [['20270601', '20270601']], created_date: '20261012' }],
    ['past_race', { domain_name: 'past_race', race_dates: [['20250524', '20250524']], created_date: '20261012' }],
  ]);
  const { entries, skippedPast } = planSitemapEntries({
    paths: [
      '/',
      '/lagg-till-lopp/',
      '/loppkalender/',
      '/loppkalender/stockholm/',
      '/neighbors/no/',
      '/loppsidor/future_race/',
      '/loppsidor/past_race/',
      '/en/race-pages/future_race/',
      '/en/race-pages/past_race/',
      '/en/race-calendar/',
      '/en/add-race/',
    ],
    racesByDomain: races,
    context,
    baseUrl: 'https://www.example.com',
    today: '2026-12-08',
  });
  assert.equal(skippedPast, 2);
  const byPath = new Map(entries.map((entry) => [entry.routePath, entry]));
  assert.equal(byPath.has('/loppsidor/past_race/'), false);
  assert.equal(byPath.has('/en/race-pages/past_race/'), false);
  assert.equal(byPath.get('/loppsidor/future_race/').group, 'races');
  assert.equal(byPath.get('/loppsidor/future_race/').lastmod, '2026-10-12');
  assert.equal(byPath.get('/en/race-pages/future_race/').group, 'en');
  assert.equal(byPath.get('/en/race-pages/future_race/').lastmod, '2026-10-12');
  assert.equal(byPath.get('/loppkalender/').group, 'calendars');
  assert.equal(byPath.get('/loppkalender/stockholm/').group, 'calendars');
  assert.equal(byPath.get('/neighbors/no/').group, 'calendars');
  assert.equal(byPath.get('/loppkalender/').lastmod, null);
  assert.equal(byPath.get('/').group, 'static');
  assert.equal(byPath.get('/lagg-till-lopp/').group, 'static');
  assert.equal(byPath.get('/en/add-race/').group, 'en');
  assert.equal(byPath.get('/en/race-calendar/').group, 'en');
  assert.equal(classifySitemapGroup('/loppsidor/future_race/', context), 'races');
});

test('native add-race slugs match the live pages', () => {
  assert.equal(nativeAddRacePath(pl, 'pl'), '/dodaj-bieg/');
  assert.equal(nativeAddRacePath(de, 'de'), '/lauf-hinzufuegen/');
});

test('sitemap index lists child sitemaps and only race urls carry lastmod', () => {
  const grouped = groupSitemapEntries([
    { url: 'https://www.example.com/loppsidor/a/', routePath: '/loppsidor/a/', group: 'races', lastmod: '2026-10-12' },
    { url: 'https://www.example.com/loppkalender/', routePath: '/loppkalender/', group: 'calendars', lastmod: null },
  ]);
  const racesXml = buildUrlsetXml(grouped.get('races'));
  const calendarsXml = buildUrlsetXml(grouped.get('calendars'));
  assert.match(racesXml, /<lastmod>2026-10-12<\/lastmod>/);
  assert.doesNotMatch(calendarsXml, /<lastmod>/);
  const index = buildSitemapIndexXml('https://www.example.com', [
    { file: 'sitemap-races.xml', lastmod: '2026-10-12' },
    { file: 'sitemap-calendars.xml', lastmod: null },
  ]);
  assert.match(index, /<sitemapindex/);
  assert.match(index, /sitemap-races\.xml/);
  assert.match(index, /<lastmod>2026-10-12<\/lastmod>/);
});

test('sitemap audit accepts a complete index and rejects a past race and a missing page', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitemap-audit-'));
  const races = new Map([
    ['future_race', { race_dates: [['20270601', '20270601']], created_date: '20261012' }],
    ['past_race', { race_dates: [['20250524', '20250524']], created_date: '20261012' }],
  ]);
  const pages = {
    '/': 'https://www.example.com/',
    '/lagg-till-lopp/': 'https://www.example.com/lagg-till-lopp/',
    '/loppkalender/': 'https://www.example.com/loppkalender/',
    '/loppsidor/future_race/': 'https://www.example.com/loppsidor/future_race/',
    '/en/add-race/': 'https://www.example.com/en/add-race/',
  };
  for (const [routePath, canonical] of Object.entries(pages)) {
    const relative = routePath === '/' ? 'index.html' : `${routePath.slice(1)}index.html`;
    const filePath = path.join(dir, relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `<link rel="canonical" href="${canonical}">`, 'utf8');
  }
  const write = (name, body) => fs.writeFileSync(path.join(dir, name), body, 'utf8');
  write(
    'sitemap-races.xml',
    buildUrlsetXml([{ url: 'https://www.example.com/loppsidor/future_race/', lastmod: '2026-10-12' }]),
  );
  write(
    'sitemap-calendars.xml',
    buildUrlsetXml([{ url: 'https://www.example.com/loppkalender/', lastmod: null }]),
  );
  write('sitemap-en.xml', buildUrlsetXml([{ url: 'https://www.example.com/en/add-race/', lastmod: null }]));
  write(
    'sitemap-static.xml',
    buildUrlsetXml([
      { url: 'https://www.example.com/', lastmod: null },
      { url: 'https://www.example.com/lagg-till-lopp/', lastmod: null },
    ]),
  );
  write(
    'sitemap.xml',
    buildSitemapIndexXml('https://www.example.com', [
      { file: 'sitemap-races.xml', lastmod: '2026-10-12' },
      { file: 'sitemap-calendars.xml', lastmod: null },
      { file: 'sitemap-en.xml', lastmod: null },
      { file: 'sitemap-static.xml', lastmod: null },
    ]),
  );
  write('robots.txt', 'User-agent: *\nAllow: /\n\nSitemap: https://www.example.com/sitemap.xml\n');

  const ok = auditSitemapDist({
    distDir: dir,
    racesByDomain: races,
    context,
    today: '2026-12-08',
    sitemapGroups: SITEMAP_GROUPS,
  });
  assert.deepEqual(ok, []);
  assert.deepEqual(readPublishedRoutePaths(dir).sort(), Object.keys(pages).sort());

  const pastXml = buildUrlsetXml([
    { url: 'https://www.example.com/loppsidor/future_race/', lastmod: '2026-10-12' },
    { url: 'https://www.example.com/loppsidor/past_race/', lastmod: '2026-10-12' },
  ]);
  write('sitemap-races.xml', pastXml);
  const pastFailures = auditSitemapDist({
    distDir: dir,
    racesByDomain: races,
    context,
    today: '2026-12-08',
    sitemapGroups: SITEMAP_GROUPS,
  });
  assert.ok(pastFailures.some((failure) => failure.includes('past-dated')));
  assert.ok(pastFailures.some((failure) => failure.includes('no built HTML')));
});
