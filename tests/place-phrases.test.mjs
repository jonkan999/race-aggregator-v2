import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadIndexYaml } from '../src/lib/content.ts';
import { loadPlaceForms } from '../src/lib/placeFormsLoad.ts';
import {
  composeHomeDocumentTitle,
  formatDateRange,
  heroTitleParts,
  homeTitle,
  inPhrase,
  placeTemplateValues,
} from '../src/lib/placePhrases.ts';
import { getBrowsePageSeoCopy } from '../src/lib/seoPageCopy.ts';
import { loadRedirectConfigs, redirectToRoute } from '../scripts/merge-vercel-redirects.mjs';
import { getBrowseCityRows, getBrowseOverviewData, qualifiedCityAliases, rowMatchesCityAliases } from '../src/lib/raceBrowse.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('home document title keeps the full brand within the hard max', () => {
  const lead = 'Calendario de carreras en España 2027 – Ruta, trail y ultra';
  const brand = 'CalendarioCorredores';
  const title = composeHomeDocumentTitle(lead, brand);
  assert.match(title, /\| CalendarioCorredores$/);
  assert.ok(title.length <= 70, title);
  assert.doesNotMatch(title, /CalendarioCorredor$/);

  const pt = loadIndexYaml('pt', 'native');
  const ptTitle = homeTitle(pt, 'native');
  assert.match(ptTitle, /\| CalendarioCorridas$/);
});

test('homepage titles do not append a second country name', () => {
  const pl = loadIndexYaml('pl', 'native');
  assert.equal(homeTitle(pl, 'native'), 'Wszystko o bieganiu w Polsce');
  const hero = heroTitleParts(pl, 'native');
  assert.equal(`${hero.lead} ${hero.accent}`.trim(), 'Wszystko o bieganiu w Polsce');
  assert.equal(hero.accent, 'w Polsce');

  const ee = loadIndexYaml('ee', 'native');
  assert.equal(homeTitle(ee, 'native'), 'Kõik jooksmisest Eestis');
  assert.equal(heroTitleParts(ee, 'native').accent, 'Eestis');

  const se = loadIndexYaml('se', 'native');
  assert.equal(homeTitle(se, 'native'), 'Allt om löpning i Sverige');

  const en = loadIndexYaml('pl', 'en');
  assert.equal(homeTitle(en, 'en'), 'Everything about running in Poland');
  assert.equal(heroTitleParts(en, 'en').accent, 'Poland');
});

test('browse templates use locative phrases and spaced genitive months', () => {
  const content = loadIndexYaml('pl', 'native');
  const category = getBrowsePageSeoCopy({
    countryCode: 'pl',
    locale: 'native',
    content,
    cacheKeys: ['category:place-forms-test'],
    kind: 'category',
    label: 'Maraton',
  });
  assert.equal(category.h1, 'Maraton biegi w Polsce');
  assert.equal(category.title, 'Maraton biegi w Polsce | BiegajPL');
  assert.doesNotMatch(category.h1, /w Polska\b/);

  const city = getBrowsePageSeoCopy({
    countryCode: 'pl',
    locale: 'native',
    content,
    cacheKeys: ['city:place-forms-test-warszawa'],
    kind: 'city',
    label: 'Warszawa',
  });
  assert.equal(city.h1, 'Biegi w Warszawie i okolicach');
  assert.match(city.title, /w Warszawie/);

  const dated = formatDateRange({
    forms: loadPlaceForms('pl'),
    yearFrom: 2026,
    monthFrom: '12',
    yearTo: 2027,
    monthTo: '12',
    fromParticle: 'od',
    toParticle: 'do',
  });
  assert.equal(dated, 'od grudnia 2026 do grudnia 2027');
  assert.doesNotMatch(dated, /odgrudzień|dogrudzień/);

  const german = formatDateRange({
    forms: null,
    yearFrom: 2026,
    monthFrom: '12',
    yearTo: 2027,
    monthTo: '12',
    fromParticle: 'von',
    toParticle: 'bis',
    monthName: () => 'Dezember',
  });
  assert.equal(german, 'von Dezember 2026 bis Dezember 2027');
});

test('a missing locative is a dash label, not a preposition plus the nominative', () => {
  const forms = loadPlaceForms('pl');
  assert.equal(inPhrase(forms, 'Atlantis'), '— Atlantis');
  const values = placeTemplateValues({ forms, market: 'Polska', label: 'Atlantis', kind: 'county' });
  assert.equal(values.label_in, '— Atlantis');
  assert.equal(values.market_in, 'w Polsce');
});

test('sample markets render a locative country and a native city', () => {
  const samples = [
    ['cz', 'Česko', 'v Česku', 'Praha', 'v Praze'],
    ['sk', 'Slovensko', 'na Slovensku', 'Bratislava', 'v Bratislave'],
    ['rs', 'Srbija', 'u Srbiji', 'Beograd', 'u Beogradu'],
    ['hu', 'Magyarország', 'Magyarországon', 'Budapest', 'Budapesten'],
    ['lt', 'Lietuva', 'Lietuvoje', 'Vilnius', 'Vilniuje'],
    ['lv', 'Latvija', 'Latvijā', 'Rīga', 'Rīgā'],
    ['fi', 'Suomi', 'Suomessa', 'Helsinki', 'Helsingissä'],
    ['ee', 'Eesti', 'Eestis', 'Tallinn', 'Tallinnas'],
  ];
  for (const [code, market, marketIn, city, cityIn] of samples) {
    const forms = loadPlaceForms(code);
    const values = placeTemplateValues({ forms, market, label: city, kind: 'city' });
    assert.equal(values.market_in, marketIn, code);
    assert.match(values.label_near, new RegExp(cityIn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), code);
    const content = loadIndexYaml(code, 'native');
    const title = homeTitle(content, 'native');
    assert.equal(title.includes(`${content.country_native} ${content.country_native}`), false, title);
    assert.doesNotMatch(title, new RegExp(`${marketIn} ${market}\\b`), title);
  }
});

function redirectBase(value) {
  return String(value ?? '')
    .replace(/\/:path\*$/, '')
    .replace(/\/+$/, '');
}

test('old city slugs are not the destination of another redirect', () => {
  const retired = [
    '/kalendarz-biegow/miasta/warsaw',
    '/en/race-calendar/cities/warsaw',
    '/jooksuvoistlused/linnad/tallinna',
    '/en/race-calendar/cities/tallinna',
  ];
  const configs = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const sources = new Set();
  const hits = [];
  for (const config of configs) {
    for (const redirect of config.redirects) {
      sources.add(redirectBase(redirect.source));
    }
  }
  for (const base of retired) {
    assert.equal(sources.has(base), true, `${base} should 308`);
  }
  for (const config of configs) {
    for (const redirect of config.redirects) {
      const destination = redirectBase(redirect.destination);
      if (retired.includes(destination)) {
        hits.push(`${config.id}: ${redirect.source} -> ${redirect.destination}`);
      }
    }
  }
  assert.deepEqual(hits, []);
});

test('a row stored under the old city spelling still matches the new city', () => {
  const warsaw = { payload: { nearest_city: 'Warsaw' } };
  assert.equal(rowMatchesCityAliases(warsaw, ['Warszawa', 'Warsaw']), true);
  assert.equal(rowMatchesCityAliases(warsaw, ['Warszawa']), false);
  const tallinn = { payload: { nearest_city: 'Tallinna' } };
  assert.equal(rowMatchesCityAliases(tallinn, ['Tallinn', 'Tallinna']), true);
  assert.equal(rowMatchesCityAliases(tallinn, ['Tallinn']), false);
});

test('renamed city pages keep the pre-change race count for the old spelling', async () => {
  const cases = [
    ['pl', 'Warszawa', 'Warsaw'],
    ['ee', 'Tallinn', 'Tallinna'],
  ];
  for (const [code, label, oldName] of cases) {
    const content = loadIndexYaml(code, 'native');
    const overview = await getBrowseOverviewData({ countryCode: code, locale: 'native', content });
    const city = overview.cities.find((entry) => entry.label === label);
    assert.ok(city, `${code} city ${label}`);
    const byNewName = await getBrowseCityRows(code, label);
    const byOldName = await getBrowseCityRows(code, oldName);
    const byBoth = await getBrowseCityRows(code, [label, oldName]);
    assert.equal(byNewName.length, byOldName.length, `${label} vs ${oldName}`);
    assert.equal(byBoth.length, byNewName.length, `${label} aliases`);
    assert.equal(byNewName.length, city.count, `${label} page vs overview`);
    // Both spellings must resolve to the same alias list (label + original_name), so rows
    // stored under either spelling land on the same city page, whatever the live data stores.
    const aliases = qualifiedCityAliases(code, label);
    assert.ok(aliases.includes(label) && aliases.includes(oldName), `${label} aliases ${aliases}`);
    assert.deepEqual(qualifiedCityAliases(code, oldName), aliases, `${oldName} resolves to ${label} aliases`);
    assert.equal(rowMatchesCityAliases({ payload: { nearest_city: oldName } }, aliases), true, `${oldName} row matches ${label}`);
    assert.equal(rowMatchesCityAliases({ payload: { nearest_city: label } }, qualifiedCityAliases(code, oldName)), true, `${label} row matches ${oldName}`);
    const oldRows = byNewName.filter((row) => row.payload?.nearest_city === oldName);
    console.log(`${label}: ${byNewName.length} races (${oldRows.length} still stored as ${oldName})`);
  }
});

test('renamed city pages 308 from the old native and /en/ URLs', () => {
  const configs = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const expectRedirect = (id, source, destination) => {
    const config = configs.find((item) => item.id === id);
    assert.ok(config, id);
    const redirect = config.redirects.find((item) => item.source === source);
    assert.ok(redirect, source);
    assert.equal(redirect.destination, destination);
    assert.equal(redirect.permanent, true);
    const route = redirectToRoute(redirect);
    assert.equal(route.status, 308);
    assert.notEqual(route.headers.Location, undefined);
  };
  expectRedirect(
    'pl-city-slugs',
    '/kalendarz-biegow/miasta/warsaw/:path*',
    '/kalendarz-biegow/miasta/warszawa/:path*',
  );
  expectRedirect(
    'pl-city-slugs',
    '/en/race-calendar/cities/warsaw/:path*',
    '/en/race-calendar/cities/warszawa/:path*',
  );
  expectRedirect(
    'ee-city-slugs',
    '/jooksuvoistlused/linnad/tallinna/:path*',
    '/jooksuvoistlused/linnad/tallinn/:path*',
  );
  expectRedirect(
    'ee-city-slugs',
    '/en/race-calendar/cities/tallinna/:path*',
    '/en/race-calendar/cities/tallinn/:path*',
  );
  assert.equal(fs.existsSync(path.join(repoRoot, 'data/countries/pl/qualified_cities.yaml')), true);
});
