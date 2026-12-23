import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import {
  categoryFilterOptionsFromYaml,
  categorySynonymRetirements,
  collapseSynonymCategoryOptions,
  isCollapsedEnglishBackyardRaceTypeCategory,
  parseCategoryFilterOptions,
} from '../src/lib/categoryFilterOptions.ts';
import { hasEnglishMerge, loadIndexYaml } from '../src/lib/content.ts';
import {
  getBrowseCategoryEntries,
  getBrowseOverviewData,
  getCategoryPageHref,
  getCategoryTypePageHref,
  listCategorySynonymRedirects,
} from '../src/lib/raceBrowse.ts';
import { missingCategorySynonymRedirects } from '../scripts/check-duplicate-race-lists.mjs';

test('synonym collapse keeps the market-language label for one distance key and range', () => {
  const verbose = { 'half marathon': 'Halvmaraton', marathon: 'Maraton', fallback: 'Blandet' };
  const raw = {
    'Half Marathon': { range: [20, 22] },
    Marathon: { range: [40, 44] },
    Halvmaraton: { range: [20, 22] },
    Maraton: { range: [40, 44] },
    '10 km': { range: [9, 11] },
    Milløp: { range: [9, 11] },
  };
  const parsed = parseCategoryFilterOptions(raw, verbose);
  const { kept, retired } = collapseSynonymCategoryOptions(parsed, verbose);
  assert.deepEqual(
    kept.map((option) => option.label),
    ['Halvmaraton', 'Maraton', '10 km', 'Milløp'],
  );
  assert.deepEqual(
    retired.map((item) => [item.option.label, item.survivor.label]),
    [
      ['Half Marathon', 'Halvmaraton'],
      ['Marathon', 'Maraton'],
    ],
  );
  const keys = categoryFilterOptionsFromYaml(raw, verbose).map((option) => option.key);
  assert.deepEqual(keys.slice(0, 3), ['half_marathon', 'marathon', '10_km']);
  assert.notEqual(keys[3], '10_km');
});

test('Norway native YAML retires the English distance slugs and English YAML does not', () => {
  const native = loadIndexYaml('no', 'native');
  const english = loadIndexYaml('no', 'en');
  assert.deepEqual(
    categorySynonymRetirements(native.category_mapping, native.verbose_local_distance_mapping).map(
      (item) => item.option.label,
    ),
    ['Half Marathon', 'Marathon'],
  );
  assert.deepEqual(
    categorySynonymRetirements(english.category_mapping, english.verbose_local_distance_mapping),
    [],
  );
  assert.equal(
    getCategoryPageHref({ countryCode: 'no', locale: 'native', content: native, categorySlug: 'marathon' }),
    '/terminliste/alle-fylker/maraton/',
  );
  assert.equal(
    getCategoryTypePageHref({
      countryCode: 'no',
      locale: 'native',
      content: native,
      categorySlug: 'half-marathon',
      raceTypeKey: 'trail',
    }),
    '/terminliste/alle-fylker/trailfjellop/halvmaraton/',
  );
  assert.equal(
    getCategoryPageHref({ countryCode: 'no', locale: 'en', content: english, categorySlug: 'marathon' }),
    '/en/race-calendar/all-regions/marathon/',
  );
});

test('Sweden and the other distance markets do not retire a second marathon label', () => {
  const countriesDir = path.join(process.cwd(), 'data', 'countries');
  const codes = fs
    .readdirSync(countriesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'int')
    .map((entry) => entry.name);
  const retiredByMarket = {};
  for (const code of codes) {
    const content = yaml.load(fs.readFileSync(path.join(countriesDir, code, 'index.yaml'), 'utf8'));
    const retired = categorySynonymRetirements(content.category_mapping, content.verbose_local_distance_mapping);
    if (retired.length > 0) {
      retiredByMarket[code] = retired.map((item) => `${item.option.label} -> ${item.survivor.label}`);
    }
  }
  assert.deepEqual(retiredByMarket, {
    no: ['Half Marathon -> Halvmaraton', 'Marathon -> Maraton'],
  });
});

test('English backyard race-type categories collapse to the all-regions backyard page', async () => {
  const countriesDir = path.join(process.cwd(), 'data', 'countries');
  const codes = fs
    .readdirSync(countriesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'int')
    .map((entry) => entry.name);
  for (const code of codes) {
    if (!hasEnglishMerge(code)) continue;
    const english = loadIndexYaml(code, 'en');
    const options = categoryFilterOptionsFromYaml(
      english.category_mapping,
      english.verbose_local_distance_mapping,
    );
    const backyardOption = options.find((option) => isCollapsedEnglishBackyardRaceTypeCategory('en', option));
    if (!backyardOption) continue;
    const overview = await getBrowseOverviewData({ countryCode: code, locale: 'en', content: english });
    const backyardType = overview.types.find((entry) => entry.key === 'backyard');
    if (!backyardType) continue;

    const categories = await getBrowseCategoryEntries({ countryCode: code, locale: 'en', content: english });
    assert.equal(
      categories.some((entry) => entry.option.kind === 'type' && entry.option.raceType === 'backyard'),
      false,
      `${code} should not index a separate English backyard-ultra category hub`,
    );
    const redirects = await listCategorySynonymRedirects({ countryCode: code, locale: 'en', content: english });
    assert.ok(
      redirects.some((redirect) => redirect.destination.includes('/backyard/') && redirect.source.includes('backyard-ultra')),
      `${code} should 308 retired English backyard-ultra URLs to /backyard/`,
    );
  }
});

test('Norway synonym redirects cover every generated native page the collapse removes', async () => {
  const content = loadIndexYaml('no', 'native');
  const redirects = await listCategorySynonymRedirects({ countryCode: 'no', locale: 'native', content });
  const sources = redirects.map((redirect) => redirect.source).sort();
  assert.ok(sources.includes('/terminliste/alle-fylker/marathon/'));
  assert.ok(sources.includes('/terminliste/alle-fylker/half-marathon/'));
  assert.ok(sources.includes('/terminliste/alle-fylker/landevei/marathon/'));
  assert.ok(sources.includes('/terminliste/alle-fylker/landevei/half-marathon/'));
  assert.ok(sources.includes('/terminliste/alle-fylker/trailfjellop/marathon/'));
  assert.ok(sources.includes('/terminliste/alle-fylker/trailfjellop/half-marathon/'));
  for (const redirect of redirects) {
    assert.equal(redirect.source.includes('/halvmaraton/') || redirect.source.includes('/maraton/'), false);
    assert.equal(
      redirect.destination.endsWith('/halvmaraton/') || redirect.destination.endsWith('/maraton/'),
      true,
      redirect.destination,
    );
  }
  const english = await listCategorySynonymRedirects({
    countryCode: 'no',
    locale: 'en',
    content: loadIndexYaml('no', 'en'),
  });
  assert.deepEqual(
    english.map((redirect) => redirect.source).sort(),
    [
      '/en/race-calendar/all-regions/backyard-ultra/',
      '/en/race-calendar/all-regions/backyard/backyard-ultra/',
    ],
  );
  assert.deepEqual(await missingCategorySynonymRedirects('no'), []);
});
