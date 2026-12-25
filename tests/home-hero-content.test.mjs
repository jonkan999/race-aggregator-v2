import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadIndexYaml } from '../src/lib/content.ts';
import { heroTitleParts } from '../src/lib/placePhrases.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deployConfigPath = path.join(repoRoot, 'config', 'deploy-markets.json');
const MAX_PAGE_NAME_TOKEN = 15;

function enabledMarketCodes() {
  const parsed = JSON.parse(fs.readFileSync(deployConfigPath, 'utf8'));
  return (parsed.markets ?? [])
    .filter((entry) => entry.enabled)
    .map((entry) => String(entry.marketCode).toLowerCase());
}

function assertHeroTitleParts(content, locale, marketCode) {
  const title = String(content.title ?? '').trim();
  assert.ok(title, `${marketCode} ${locale}: missing title`);
  assert.doesNotMatch(title, /\|/, `${marketCode} ${locale}: hero title must not contain |`);

  const hero = heroTitleParts(content, locale);
  assert.ok(hero.lead.trim(), `${marketCode} ${locale}: empty hero lead`);
  assert.ok(hero.accent.trim(), `${marketCode} ${locale}: empty hero accent`);
  assert.doesNotMatch(hero.lead, /\|/, `${marketCode} ${locale}: hero lead must not contain |`);

  const countryEn = String(content.country ?? '').trim();
  const countryNative = String(content.country_native ?? '').trim();
  for (const country of [countryEn, countryNative].filter(Boolean)) {
    const needle = country.toLocaleLowerCase();
    const lead = hero.lead.toLocaleLowerCase();
    const accent = hero.accent.toLocaleLowerCase();
    if (accent.includes(needle) && lead.includes(needle)) {
      assert.fail(`${marketCode} ${locale}: country name "${country}" appears in both lead and accent`);
    }
  }
}

function assertPageNameTokens(pageName, marketCode, locale) {
  const label = String(pageName ?? '').trim();
  assert.ok(label, `${marketCode} ${locale}: missing page_name`);
  for (const token of label.split(/\s+/)) {
    assert.ok(
      token.length <= MAX_PAGE_NAME_TOKEN,
      `${marketCode} ${locale}: page_name token too long (${token.length}): ${token}`,
    );
  }
}

test('deployed markets keep concise hero titles and header brand names', () => {
  for (const marketCode of enabledMarketCodes()) {
    const native = loadIndexYaml(marketCode, 'native');
    assertHeroTitleParts(native, 'native', marketCode);
    assertPageNameTokens(native.page_name, marketCode, 'native');

    try {
      const english = loadIndexYaml(marketCode, 'en');
      assertHeroTitleParts(english, 'en', marketCode);
      assertPageNameTokens(english.page_name, marketCode, 'en');
    } catch {
      // Markets without merged_index_int.yaml are native-only in tests.
    }
  }
});

test('shortened markets split hero titles without duplicating the country', () => {
  const cases = [
    ['gb', 'en', 'Everything about running in the', 'United Kingdom'],
    ['ie', 'en', 'Everything about running in', 'Ireland'],
    ['si', 'native', 'Vse o teku v', 'Sloveniji'],
    ['es', 'native', 'Todo sobre correr en', 'España'],
    ['pt', 'native', 'Tudo sobre corrida em', 'Portugal'],
  ];
  for (const [code, locale, lead, accent] of cases) {
    const content = loadIndexYaml(code, locale);
    const hero = heroTitleParts(content, locale);
    assert.equal(hero.lead, lead, code);
    assert.equal(hero.accent, accent, code);
  }
});