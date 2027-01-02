/**
 * Content contract checks for synced market YAML.
 *
 * scripts/sync-collector-market.mjs overwrites all of data/countries/{code}/ from
 * race-collector-v2 — native copy and qualified_cities fixes must be committed in the
 * collector so they survive daily sync.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { transliterateForSlug } from '../src/lib/slugifyShared.js';
import { qualifiedCitiesEntriesFromParsed } from '../src/lib/qualifiedCitiesParse.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const countriesDir = resolveCountriesRoot(repoRoot);
const ignoredPaths = [
  'category_mapping',
  'county_mapping',
  'month_mapping',
  'month_mapping_short',
  'type_options',
  'type_slug_source',
  'verbose_local_distance_mapping',
  'distance_mapping',
  'language_settings',
  'languages',
];
const disallowedTopLevelKeys = new Set(['language_settings', 'languages']);
const SWEDISH_NATIVE_SEED_TERMS = [
  'bläddra bland',
  'jämför datum',
  'den här sidan',
  'löplopp',
  'i hela sverige',
  'över hela sverige',
  'loppkartan',
  'sverige',
];
const SWEDISH_ENGLISH_SEED_TERMS = [
  'across sweden',
  'in sweden',
  'running calendar in sweden',
  'loppkartan',
];
const SEED_LEAK_IGNORED_PATHS = [
  'footer.social_links',
  'contact.content.email.address',
  'privacy_page.contact_email',
];
const EXPECTED_SEO_GENERATOR_VERSION = 'browse-seo-cache-v2';
const MAPBOX_CENTERS = loadJson(path.join(repoRoot, 'config', 'mapbox-centers.json'), {});
const MAPBOX_CENTER_TOLERANCE = 0.25;

/** Pairs where Dutch UI label intentionally differs from collector original_name (BE). */
const BE_QUALIFIED_CITY_NAME_PAIRS = new Set(
  [
    ['Luik', 'Liege'],
    ['Vlerken', 'Fleron'],
    ['Flémalle-Haute', 'Flemalle-Haute'],
    ['Visé', 'Vise'],
    ['Namen', 'Namur'],
    ['Vleurgat', 'Fleurus'],
    ['Brussel', 'Brussels'],
    ['Châtelet', 'Chatelet'],
    ['La Louvière', 'La Louviere'],
    ['Pont-à-Celles', 'Pont-a-Celles'],
    ['Zinnik', 'Soignies'],
    ['Lessen', 'Lessines'],
    ['Puurs-Sint-Amands', 'Puurs'],
    ['Marke-en-Famenne', 'Marche-en-Famenne'],
    ['Sint-Gillis', 'Saint-Ghislain'],
    ['Bergen', 'Mons'],
    ['Aarlen', 'Arlon'],
    ['Doornik', 'Tournai'],
    ['Oostende', 'Ostend'],
    ['Moeskroen', 'Mouscron'],
    ['Rijsel', 'Lille'],
  ].map(([name, original]) => `${name}|${original}`),
);

const BE_FORBIDDEN_QUALIFIED_CITY_PAIRS = new Set(['Schaerbeek|Chaudfontaine']);

function normalizeCityToken(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function firstCityToken(value) {
  const normalized = normalizeCityToken(value);
  const [first] = normalized.split(/\s+/);
  return first ?? '';
}

function cityNameTokensRelate(name, originalName) {
  const a = firstCityToken(name);
  const b = firstCityToken(originalName);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4)))) {
    return true;
  }
  return a.includes(b) || b.includes(a);
}

function validateBeQualifiedCities(countryDir) {
  const filePath = path.join(countryDir, 'qualified_cities.yaml');
  if (!fs.existsSync(filePath)) return [];

  const parsed = yaml.load(fs.readFileSync(filePath, 'utf8'));
  const entries = qualifiedCitiesEntriesFromParsed(parsed);
  if (entries.length === 0) {
    return [`be: qualified_cities.yaml must contain a cities array`];
  }

  const problems = [];
  for (const entry of entries) {
    const name = textValue(entry?.name);
    const originalName = textValue(entry?.original_name);
    if (!name || !originalName) continue;

    const pairKey = `${name}|${originalName}`;
    if (BE_FORBIDDEN_QUALIFIED_CITY_PAIRS.has(pairKey)) {
      problems.push(
        `be: qualified_cities entry "${name}" / original_name "${originalName}" is a known corrupted pair (fix in race-collector-v2)`,
      );
      continue;
    }

    if (normalizeCityToken(name) === normalizeCityToken(originalName)) continue;

    if (BE_QUALIFIED_CITY_NAME_PAIRS.has(pairKey)) continue;

    if (!cityNameTokensRelate(name, originalName)) {
      problems.push(
        `be: qualified_cities name "${name}" does not match original_name "${originalName}" (unrelated display pair; fix collector or add to BE allowlist if intentional)`,
      );
    }
  }

  return problems;
}

function loadYaml(filePath) {
  return yaml.load(fs.readFileSync(filePath, 'utf8')) ?? {};
}

function shouldIgnore(pathKey) {
  return ignoredPaths.some((prefix) => pathKey === prefix || pathKey.startsWith(`${prefix}.`));
}

function collectLeafPaths(value, prefix = '', result = new Set()) {
  if (Array.isArray(value)) {
    if (value.length === 0 && prefix) result.add(`${prefix}[]`);
    for (const entry of value) {
      collectLeafPaths(entry, prefix ? `${prefix}[]` : '[]', result);
    }
    return result;
  }

  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      collectLeafPaths(nested, nextPrefix, result);
    }
    return result;
  }

  if (prefix) result.add(prefix);
  return result;
}

function collectTextLeaves(value, prefix = '', result = []) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectTextLeaves(entry, prefix ? `${prefix}[]` : '[]', result);
    }
    return result;
  }

  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      collectTextLeaves(nested, nextPrefix, result);
    }
    return result;
  }

  if (prefix && typeof value === 'string' && value.trim()) {
    result.push({ path: prefix, text: value.trim().toLowerCase() });
  }

  return result;
}

function textValue(value) {
  return String(value ?? '').trim();
}

function slugify(input, countryCode) {
  let s = transliterateForSlug(input, countryCode);
  s = s.normalize('NFKD').replace(/\p{M}/gu, '');
  s = s.replace(/[^a-z0-9\s-]/g, '');
  s = s.replace(/[\s-]+/g, '-').replace(/^-|-$/g, '');
  return s;
}

function trainingPlansEnabled(content) {
  return Boolean(
    textValue(content?.navigation?.['training-plans']) ||
      textValue(content?.training_plans?.title),
  );
}

function trainingPlansLocaleCode(countryCode, nativeContent, locale) {
  if (locale === 'en') return 'en';
  if (textValue(nativeContent?.primary_language).toLowerCase() === 'en') return 'en';
  const raw = textValue(nativeContent?.country_language_code) || countryCode;
  return raw.split('-')[0] || countryCode;
}

function loadJson(filePath, fallback = {}) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function entryText(entry) {
  return [
    String(entry?.title ?? ''),
    String(entry?.meta_description ?? ''),
    String(entry?.h1 ?? ''),
    String(entry?.paragraph ?? ''),
  ]
    .join(' ')
    .toLowerCase();
}

function shouldIgnoreSeedLeakPath(pathKey) {
  return SEED_LEAK_IGNORED_PATHS.some((prefix) => pathKey === prefix || pathKey.startsWith(`${prefix}.`));
}

function looksLikeUrlOrEmail(value) {
  return /^https?:\/\//i.test(value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function collectInvalidSeoCacheEntries(cache, predicate) {
  return Object.entries(cache)
    .filter(([key, entry]) => predicate(key, entry))
    .slice(0, 20)
    .map(([key]) => key);
}

const explicitCountries = process.argv.slice(2).map((value) => value.trim().toLowerCase()).filter(Boolean);
const countryCodes =
  explicitCountries.length > 0
    ? explicitCountries
    : [getActiveMarketCode()];
const failures = [];

for (const countryCode of countryCodes) {
  const countryDir = path.join(countriesDir, countryCode);
  const requestedExplicitly = explicitCountries.includes(countryCode);
  if (!fs.existsSync(countryDir) || !fs.statSync(countryDir).isDirectory() || countryCode === 'int') {
    if (requestedExplicitly && countryCode !== 'int') {
      failures.push(`${countryCode}: missing data/countries/${countryCode}/ (sync from race-collector-v2)`);
    }
    continue;
  }

  const nativeFile = path.join(countryDir, 'index.yaml');
  const englishFile = path.join(countryDir, 'merged_index_int.yaml');
  if (!fs.existsSync(nativeFile) || !fs.existsSync(englishFile)) {
    if (requestedExplicitly) {
      failures.push(`${countryCode}: missing index.yaml and/or merged_index_int.yaml`);
    }
    continue;
  }

  const nativeContent = loadYaml(nativeFile);
  const englishContent = loadYaml(englishFile);

  if (countryCode === 'be') {
    failures.push(...validateBeQualifiedCities(countryDir));
  }

  if (countryCode === 'lt') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'begimo_puslapiai') {
      failures.push(
        'lt: native race_page_folder_name must be ASCII begimo_puslapiai (Unicode bėgimo_puslapiai is a one-off 308 in config/redirects/lt-begimo-puslapiai.json, not a generated route)',
      );
    }
  }
  if (countryCode === 'fi') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'kilpailusivut') {
      failures.push(
        'fi: native race_page_folder_name must be ASCII kilpailusivut (no Unicode rename or extra redirects)',
      );
    }
  }
  if (countryCode === 'dk') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'lobsider') {
      failures.push(
        'dk: native race_page_folder_name must be ASCII lobsider (København → Hovedstaden is a one-off 308 in config/redirects/dk-kobenhavn.json, not a generated route)',
      );
    }
  }
  if (countryCode === 'nl') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'looppaginas') {
      failures.push(
        'nl: native race_page_folder_name must be ASCII looppaginas (live hardlooplijst.nl race-detail folder; no Unicode rename or extra redirects)',
      );
    }

    const englishFolder = String(englishContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (englishFolder && englishFolder !== 'race-pages') {
      failures.push('nl: English race_page_folder_name must be race-pages');
    }

    const nativeListSlug = slugify(
      textValue(nativeContent.navigation?.['race-list']) ||
        textValue(nativeContent.race_list_name) ||
        textValue(nativeContent.page_name),
      'nl',
    );
    if (nativeListSlug && nativeListSlug !== 'hardloopkalender') {
      failures.push(`nl: native race list slug must be hardloopkalender, got ${nativeListSlug}`);
    }

    const englishListSlug = slugify(
      textValue(englishContent.navigation?.['race-list']) ||
        textValue(englishContent.race_list_name) ||
        textValue(englishContent.page_name),
      'nl',
    );
    if (englishListSlug && englishListSlug !== 'race-calendar') {
      failures.push(`nl: English race list slug must be race-calendar, got ${englishListSlug}`);
    }

    const citiesSlug = slugify(
      textValue(nativeContent.seo_cities_folder_name) ||
        textValue(nativeContent.browse_by_category?.cities),
      'nl',
    );
    if (citiesSlug && citiesSlug !== 'steden') {
      failures.push(`nl: native cities folder slug must be steden, got ${citiesSlug}`);
    }

    const countyMapping = nativeContent?.county_mapping ?? {};
    for (const [raw, mapped] of Object.entries(countyMapping)) {
      const label = textValue(mapped) || textValue(raw);
      if (!/frysl|friesland/i.test(`${raw} ${label}`)) continue;
      const countySlug = slugify(label, 'nl');
      if (countySlug !== 'fryslan') {
        failures.push(
          `nl: Fryslân county slug must be ASCII fryslan (do not map the label to Friesland), got ${countySlug} from "${label}"`,
        );
      }
    }
  }
  if (countryCode === 'lv') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'skrejiena_lapas') {
      failures.push('lv: native race_page_folder_name must be ASCII skrejiena_lapas (skrejienukalendars.com; no Unicode folder)');
    }
    const englishFolder = String(englishContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (englishFolder && englishFolder !== 'race-pages') {
      failures.push('lv: English race_page_folder_name must be race-pages');
    }
    const nativeListSlug = slugify(
      textValue(nativeContent.navigation?.['race-list']) ||
        textValue(nativeContent.race_list_name) ||
        textValue(nativeContent.page_name),
      'lv',
    );
    if (nativeListSlug !== 'skrejienu-kalendars') {
      failures.push(`lv: native race list slug must be skrejienu-kalendars, got ${nativeListSlug}`);
    }
    const englishListSlug = slugify(
      textValue(englishContent.navigation?.['race-list']) ||
        textValue(englishContent.race_list_name) ||
        textValue(englishContent.page_name),
      'lv',
    );
    if (englishListSlug && englishListSlug !== 'race-calendar') {
      failures.push(`lv: English race list slug must be race-calendar, got ${englishListSlug}`);
    }
  }
  if (countryCode === 'no') {
    const folder = String(nativeContent.race_page_folder_name ?? '').trim().normalize('NFC');
    if (folder !== 'lopssider') {
      failures.push(
        'no: native race_page_folder_name must be the live ASCII lopssider (legacy race slugs keep underscores; past races are one-off 308s in config/redirects/no-legacy-race-pages.json)',
      );
    }
  }
  const trainingPlansAreEnabled =
    trainingPlansEnabled(nativeContent) || trainingPlansEnabled(englishContent);

  for (const content of [nativeContent, englishContent]) {
    for (const key of Object.keys(content)) {
      if (disallowedTopLevelKeys.has(key)) {
        failures.push(`${countryCode}: remove deprecated top-level key "${key}"`);
      }
    }
  }

  const nativePaths = [...collectLeafPaths(nativeContent)].filter((key) => !shouldIgnore(key));
  const englishPaths = [...collectLeafPaths(englishContent)].filter((key) => !shouldIgnore(key));
  const nativeOnly = nativePaths.filter((key) => !englishPaths.includes(key)).sort();
  const englishOnly = englishPaths.filter((key) => !nativePaths.includes(key)).sort();

  if (nativeOnly.length > 0) {
    failures.push(
      `${countryCode}: missing in merged_index_int.yaml -> ${nativeOnly.slice(0, 20).join(', ')}`,
    );
  }
  if (englishOnly.length > 0) {
    failures.push(
      `${countryCode}: missing in index.yaml -> ${englishOnly.slice(0, 20).join(', ')}`,
    );
  }

  if (countryCode !== 'se') {
    const nativeSeedLeakPaths = collectTextLeaves(nativeContent)
      .filter(({ path, text }) => !shouldIgnoreSeedLeakPath(path) && !looksLikeUrlOrEmail(text))
      .filter(({ text }) => SWEDISH_NATIVE_SEED_TERMS.some((term) => text.includes(term)))
      .slice(0, 20)
      .map(({ path }) => path);
    if (nativeSeedLeakPaths.length > 0) {
      failures.push(
        `${countryCode}: native index.yaml still contains Sweden-seed copy -> ${nativeSeedLeakPaths.join(', ')}`,
      );
    }

    const englishSeedLeakPaths = collectTextLeaves(englishContent)
      .filter(({ path, text }) => !shouldIgnoreSeedLeakPath(path) && !looksLikeUrlOrEmail(text))
      .filter(({ text }) => SWEDISH_ENGLISH_SEED_TERMS.some((term) => text.includes(term)))
      .slice(0, 20)
      .map(({ path }) => path);
    if (englishSeedLeakPaths.length > 0) {
      failures.push(
        `${countryCode}: merged_index_int.yaml still contains Sweden-seed copy -> ${englishSeedLeakPaths.join(', ')}`,
      );
    }
  }

  const finalRacesPath = path.join(countryDir, 'final_races.json');
  const finalRaces = loadJson(finalRacesPath, []);
  if (Array.isArray(finalRaces) && finalRaces.length > 0) {
    const countyKeys = [...new Set(
      finalRaces
        .map((row) => textValue(row?.county))
        .filter(Boolean),
    )];

    if (countyKeys.length > 0) {
      const nativeCountyMapping = nativeContent?.county_mapping ?? {};
      const englishCountyMapping = englishContent?.county_mapping ?? {};

      const missingNativeCountyMappings = countyKeys
        .filter((countyLabel) => !textValue(nativeCountyMapping?.[countyLabel]))
        .slice(0, 20);
      if (missingNativeCountyMappings.length > 0) {
        failures.push(
          `${countryCode}: native county_mapping missing raw county labels -> ${missingNativeCountyMappings.join(', ')}`,
        );
      }

      const missingEnglishCountyMappings = countyKeys
        .filter((countyLabel) => !textValue(englishCountyMapping?.[countyLabel]))
        .slice(0, 20);
      if (missingEnglishCountyMappings.length > 0) {
        failures.push(
          `${countryCode}: English county_mapping missing raw county labels -> ${missingEnglishCountyMappings.join(', ')}`,
        );
      }
    }
  }

  if (trainingPlansAreEnabled) {
    const expectedTrainingPlanFiles = [
      path.join(
        countryDir,
        'json',
        `training_plans_processed_${trainingPlansLocaleCode(countryCode, nativeContent, 'native')}.json`,
      ),
      path.join(countryDir, 'json', 'training_plans_processed_en.json'),
    ];

    for (const filePath of expectedTrainingPlanFiles) {
      if (!fs.existsSync(filePath)) {
        failures.push(
          `${countryCode}: training plans UI is enabled but missing collector-synced artifact ${path.relative(countryDir, filePath)}`,
        );
        continue;
      }

      const payload = loadJson(filePath, null);
      if (!payload || typeof payload !== 'object' || typeof payload.plans !== 'object') {
        failures.push(
          `${countryCode}: invalid training plans payload ${path.relative(countryDir, filePath)} (expected object with plans)`,
        );
      }
    }
  }

  const expectedMapCenter = MAPBOX_CENTERS[countryCode];
  if (expectedMapCenter && typeof expectedMapCenter.latitude === 'number') {
    for (const [label, content] of [
      ['native', nativeContent],
      ['English', englishContent],
    ]) {
      const center = content?.mapbox_center ?? {};
      const lat = Number(center.latitude);
      const lng = Number(center.longitude);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat - expectedMapCenter.latitude) > MAPBOX_CENTER_TOLERANCE ||
        Math.abs(lng - expectedMapCenter.longitude) > MAPBOX_CENTER_TOLERANCE
      ) {
        failures.push(
          `${countryCode}: ${label} mapbox_center must be near ${expectedMapCenter.latitude}, ${expectedMapCenter.longitude} (got ${center.latitude}, ${center.longitude})`,
        );
      }
    }

    for (const wrongCode of ['nl', 'at']) {
      if (wrongCode === countryCode) continue;
      const wrongCenter = MAPBOX_CENTERS[wrongCode];
      if (!wrongCenter) continue;
      const center = nativeContent?.mapbox_center ?? {};
      const lat = Number(center.latitude);
      const lng = Number(center.longitude);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Math.abs(lat - wrongCenter.latitude) <= MAPBOX_CENTER_TOLERANCE &&
        Math.abs(lng - wrongCenter.longitude) <= MAPBOX_CENTER_TOLERANCE
      ) {
        failures.push(
          `${countryCode}: native mapbox_center matches ${wrongCode} defaults (${wrongCenter.latitude}, ${wrongCenter.longitude}) — use config/mapbox-centers.json for ${countryCode}`,
        );
      }
    }
  }

  if (countryCode !== 'se') {
    const nativeSeoCache = loadJson(path.join(countryDir, 'seo_content_cache.json'), {});
    const englishSeoCache = loadJson(path.join(countryDir, 'seo_content_cache_en.json'), {});

    const staleNativeVersions = collectInvalidSeoCacheEntries(
      nativeSeoCache,
      (_, entry) => String(entry?._generator_version ?? '') !== EXPECTED_SEO_GENERATOR_VERSION,
    );
    if (staleNativeVersions.length > 0) {
      failures.push(
        `${countryCode}: native browse SEO cache contains stale generator versions -> ${staleNativeVersions.join(', ')}`,
      );
    }

    const staleEnglishVersions = collectInvalidSeoCacheEntries(
      englishSeoCache,
      (_, entry) => String(entry?._generator_version ?? '') !== EXPECTED_SEO_GENERATOR_VERSION,
    );
    if (staleEnglishVersions.length > 0) {
      failures.push(
        `${countryCode}: English browse SEO cache contains stale generator versions -> ${staleEnglishVersions.join(', ')}`,
      );
    }

    const mismatchedNativeKeys = collectInvalidSeoCacheEntries(
      nativeSeoCache,
      (key, entry) => String(entry?._cache_key ?? '') !== key,
    );
    if (mismatchedNativeKeys.length > 0) {
      failures.push(
        `${countryCode}: native browse SEO cache has mismatched _cache_key metadata -> ${mismatchedNativeKeys.join(', ')}`,
      );
    }

    const mismatchedEnglishKeys = collectInvalidSeoCacheEntries(
      englishSeoCache,
      (key, entry) => String(entry?._cache_key ?? '') !== key,
    );
    if (mismatchedEnglishKeys.length > 0) {
      failures.push(
        `${countryCode}: English browse SEO cache has mismatched _cache_key metadata -> ${mismatchedEnglishKeys.join(', ')}`,
      );
    }

    const nativeLeaked = collectInvalidSeoCacheEntries(
      nativeSeoCache,
      (_, entry) => SWEDISH_NATIVE_SEED_TERMS.some((term) => entryText(entry).includes(term)),
    );
    if (nativeLeaked.length > 0) {
      failures.push(`${countryCode}: native browse SEO cache still contains Sweden-seed copy -> ${nativeLeaked.join(', ')}`);
    }

    const englishLeaked = collectInvalidSeoCacheEntries(
      englishSeoCache,
      (_, entry) => SWEDISH_ENGLISH_SEED_TERMS.some((term) => entryText(entry).includes(term)),
    );
    if (englishLeaked.length > 0) {
      failures.push(`${countryCode}: English browse SEO cache still contains Sweden-seed copy -> ${englishLeaked.join(', ')}`);
    }
  }
}

if (failures.length > 0) {
  console.error('Content contract validation failed:\n');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log('Content contract validation passed.');
