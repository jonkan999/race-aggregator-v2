import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import {
  asciiAliasRacePageFolder,
  preserveRacePageFolderName,
  transliterateForSlug,
} from '../src/lib/slugifyShared.js';
import { hasEnglishLocaleMirror } from '../src/lib/marketLocale.shared.mjs';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pagesDir = path.join(repoRoot, 'src', 'pages');
const countriesDir = path.join(repoRoot, 'data', 'countries');
const manifestPath = path.join(repoRoot, 'scripts', '.generated-market-routes.json');
const country = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();

const nativeTemplates = {
  'add-race': 'lagg-till-lopp',
  'measure-route': 'mat-din-runda',
  'training-plans': 'traningsprogram',
  'pace-calculator': 'fartomvandlare',
  'racetime-estimator': 'uppskatta-din-sluttid',
  'about-us': 'om-oss',
  contact: 'kontakta-oss',
  privacy: 'privacy',
};

const englishTemplates = {
  'add-race': 'add-race',
  'measure-route': 'measure-your-route',
  'training-plans': 'training-plans',
  'pace-calculator': 'pace-converter',
  'racetime-estimator': 'estimate-your-finish-time',
  'about-us': 'about-us',
  contact: 'contact-us',
  privacy: 'privacy',
};

function loadYaml(filePath) {
  return yaml.load(fs.readFileSync(filePath, 'utf8')) ?? {};
}

function slugify(input, countryCode) {
  let s = transliterateForSlug(input, countryCode);
  s = s.normalize('NFKD').replace(/\p{M}/gu, '');
  s = s.replace(/[^a-z0-9\s-]/g, '');
  s = s.replace(/[\s-]+/g, '-').replace(/^-|-$/g, '');
  return s;
}

function auxiliaryLabel(content, pageKey) {
  switch (pageKey) {
    case 'add-race':
      return content.navigation?.['add-race'] ?? content.add_race_title ?? '';
    case 'measure-route':
      return content.navigation?.['measure-route'] ?? content.measure_route_title ?? '';
    case 'training-plans':
      return content.navigation?.['training-plans'] ?? content.training_plans?.title ?? '';
    case 'pace-calculator':
      return content.navigation?.['pace-calculator'] ?? content.pace_calculator_title ?? '';
    case 'racetime-estimator':
      return content.navigation?.['racetime-estimator'] ?? content.racetime_estimator_title ?? '';
    case 'about-us':
      return content.navigation?.['about-us'] ?? content.about_us?.title ?? '';
    case 'contact':
      return content.navigation?.contact ?? content.contact?.title ?? '';
    case 'privacy':
      return content.auxiliary_pages?.['privacy-policy'] ?? content.footer?.privacy ?? content.privacy_page?.title ?? '';
    default:
      return '';
  }
}

function routeSegment(content, pageKey, locale) {
  const label = String(auxiliaryLabel(content, pageKey) ?? '').trim();
  const fallback = locale === 'en' ? englishTemplates[pageKey] : nativeTemplates[pageKey];
  return (label ? slugify(label, country) : '') || fallback;
}

function racePageFolder(content, locale) {
  const fallback = locale === 'en' ? 'race-pages' : 'loppsidor';
  // Collector-owned segment: keep the configured letters/underscores. Do not slugify.
  return preserveRacePageFolderName(content.race_page_folder_name) || fallback;
}

function isGeneratedRaceDetailRoute(filePath) {
  return filePath.replaceAll('\\', '/').includes('/[domain]/');
}

function writeFileIfChanged(filePath, content) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (existing === content) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function deleteFileIfExists(filePath) {
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { recursive: true, force: true });
  }
}

function loadPreviousManifest() {
  if (!fs.existsSync(manifestPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return Array.isArray(parsed.files) ? parsed.files : [];
  } catch {
    return [];
  }
}

function saveManifest(files) {
  fs.writeFileSync(manifestPath, `${JSON.stringify({ files }, null, 2)}\n`, 'utf8');
}

function wrapperImport(fromFile, toFile) {
  let rel = path.relative(path.dirname(fromFile), toFile).replaceAll(path.sep, '/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel;
}

function auxiliaryWrapperContent(fromFile, templateFile) {
  return `---\nimport Page from '${wrapperImport(fromFile, templateFile)}';\n---\n\n<Page />\n`;
}

function raceDetailWrapperContent(locale, folderName) {
  const componentImport = locale === 'en' ? '../../../../components/RaceDetailPage.astro' : '../../../components/RaceDetailPage.astro';
  const helperImport = locale === 'en' ? '../../../../lib/raceDetailRoutePage' : '../../../lib/raceDetailRoutePage';
  const contentImport = locale === 'en' ? '../../../../lib/content' : '../../../lib/content';
  const segmentsImport = locale === 'en' ? '../../../../lib/routeSegments' : '../../../lib/routeSegments';
  const localeCode = locale === 'en' ? 'en' : 'native';
  const serializedFolder = JSON.stringify(folderName);
  return `---
import RaceDetailPage from '${componentImport}';
import { loadIndexYaml } from '${contentImport}';
import { getRaceDetailStaticPaths, loadRaceDetailRoute } from '${helperImport}';
import { isRacePageFolderMatch } from '${segmentsImport}';

export async function getStaticPaths() {
  const country = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();
  const content = loadIndexYaml(country, '${localeCode}');
  if (!isRacePageFolderMatch(content, '${localeCode}', ${serializedFolder})) {
    return [];
  }
  return getRaceDetailStaticPaths(country);
}

const country = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();
const { domain } = Astro.params;
const result = await loadRaceDetailRoute({ countryCode: country, locale: '${localeCode}', domain: String(domain ?? '') });

if ('redirectTo' in result) {
  return Astro.redirect(result.redirectTo, 302);
}
---

<RaceDetailPage
  country={country}
  locale="${localeCode}"
  content={result.content}
  row={result.row}
  allRows={result.allRows}
  canonicalPath={result.canonicalPath}
  alternateHref={result.alternateHref}
  noindex={Astro.url.pathname !== result.canonicalPath}
/>
`;
}

function writeRaceDetailFolder(locale, folderName, generatedFiles) {
  const target =
    locale === 'en'
      ? path.join(pagesDir, 'en', folderName, '[domain]', 'index.astro')
      : path.join(pagesDir, folderName, '[domain]', 'index.astro');
  writeFileIfChanged(target, raceDetailWrapperContent(locale, folderName));
  generatedFiles.push(path.relative(repoRoot, target));
}

const nativeContent = loadYaml(path.join(countriesDir, country, 'index.yaml'));
const englishMirror = hasEnglishLocaleMirror(countriesDir, country);
const englishContent = englishMirror
  ? loadYaml(path.join(countriesDir, country, 'merged_index_int.yaml'))
  : {};
const generatedFiles = [];
const previousManifest = loadPreviousManifest();

for (const filePath of previousManifest) {
  // Keep other markets' race-detail folders (jooksulehed, rennseiten, lobsider, looppaginas, …).
  // Auxiliary wrappers still swap per MARKET_CODE.
  // LT Unicode /bėgimo_puslapiai is a one-off 308, not a generated route.
  // DK /lobekalender/kobenhavn is a one-off 308 onto /lobekalender/hovedstaden, not a generated route.
  // NL Fryslân county slug is ASCII fryslan (live already), not a generated redirect.
  if (isGeneratedRaceDetailRoute(filePath)) continue;
  deleteFileIfExists(path.join(repoRoot, filePath));
}

for (const [pageKey, templateSegment] of Object.entries(nativeTemplates)) {
  const segment = routeSegment(nativeContent, pageKey, 'native');
  if (segment === templateSegment) continue;
  const target = path.join(pagesDir, `${segment}.astro`);
  const template = path.join(pagesDir, `${templateSegment}.astro`);
  writeFileIfChanged(target, auxiliaryWrapperContent(target, template));
  generatedFiles.push(path.relative(repoRoot, target));
}

if (englishMirror) {
  for (const [pageKey, templateSegment] of Object.entries(englishTemplates)) {
    const segment = routeSegment(englishContent, pageKey, 'en');
    if (segment === templateSegment) continue;
    const target = path.join(pagesDir, 'en', `${segment}.astro`);
    const template = path.join(pagesDir, 'en', `${templateSegment}.astro`);
    writeFileIfChanged(target, auxiliaryWrapperContent(target, template));
    generatedFiles.push(path.relative(repoRoot, target));
  }
}

const nativeRaceFolder = racePageFolder(nativeContent, 'native');
if (nativeRaceFolder !== 'loppsidor') {
  writeRaceDetailFolder('native', nativeRaceFolder, generatedFiles);
  const nativeAlias = asciiAliasRacePageFolder(nativeRaceFolder);
  if (nativeAlias) writeRaceDetailFolder('native', nativeAlias, generatedFiles);
}

if (englishMirror) {
  const englishRaceFolder = racePageFolder(englishContent, 'en');
  if (englishRaceFolder !== 'race-pages') {
    writeRaceDetailFolder('en', englishRaceFolder, generatedFiles);
    const englishAlias = asciiAliasRacePageFolder(englishRaceFolder);
    if (englishAlias) writeRaceDetailFolder('en', englishAlias, generatedFiles);
  }
}

saveManifest([...new Set([...previousManifest.filter(isGeneratedRaceDetailRoute), ...generatedFiles])]);
