import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import {
  asciiAliasRacePageFolder,
  preserveRacePageFolderName,
  transliterateForSlug,
} from '../../src/lib/slugifyShared.js';
import { contentChangedOn, racePageIsPast, todayIsoUtc } from '../../src/lib/raceContentChangedAt.mjs';
import { hasEnglishLocaleMirror } from '../../src/lib/marketLocale.shared.mjs';

export const SITEMAP_GROUPS = [
  ['races', 'sitemap-races.xml'],
  ['calendars', 'sitemap-calendars.xml'],
  ['en', 'sitemap-en.xml'],
  ['static', 'sitemap-static.xml'],
];

export function sitemapGroupsForMarket(countriesRoot, countryCode) {
  if (!hasEnglishLocaleMirror(countriesRoot, countryCode)) {
    return SITEMAP_GROUPS.filter(([group]) => group !== 'en');
  }
  return SITEMAP_GROUPS;
}

const NATIVE_ADD_RACE_FALLBACK = 'lagg-till-lopp';

export function slugifyLabel(input, countryCode) {
  let value = transliterateForSlug(String(input ?? ''), countryCode);
  value = value.normalize('NFKD').replace(/\p{M}/gu, '');
  value = value.replace(/[^a-z0-9\s-]/g, '');
  value = value.replace(/[\s-]+/g, '-').replace(/^-|-$/g, '');
  return value;
}

function listSlug(content, countryCode) {
  const primary = String(content?.navigation?.['race-list'] ?? '').trim();
  const fallback = String(content?.race_list_name ?? content?.page_name ?? '').trim();
  return slugifyLabel(primary, countryCode) || slugifyLabel(fallback, countryCode) || 'race-calendar';
}

function raceFolderSet(content, fallback) {
  const folder = preserveRacePageFolderName(content?.race_page_folder_name) || fallback;
  const folders = new Set([folder]);
  const alias = asciiAliasRacePageFolder(folder);
  if (alias) folders.add(alias);
  return folders;
}

export function nativeAddRacePath(content, countryCode) {
  const label = String(content?.navigation?.['add-race'] ?? content?.add_race_title ?? '').trim();
  const slug = slugifyLabel(label, countryCode) || NATIVE_ADD_RACE_FALLBACK;
  return `/${slug}/`;
}

export function loadSitemapContext(countriesRoot, countryCode) {
  const native = yaml.load(fs.readFileSync(path.join(countriesRoot, countryCode, 'index.yaml'), 'utf8'));
  const englishPath = path.join(countriesRoot, countryCode, 'merged_index_int.yaml');
  const english = fs.existsSync(englishPath) ? yaml.load(fs.readFileSync(englishPath, 'utf8')) : {};
  return {
    countryCode,
    nativeRaceFolders: raceFolderSet(native, 'loppsidor'),
    englishRaceFolders: raceFolderSet(english, 'race-pages'),
    nativeListPath: `/${listSlug(native, countryCode)}/`,
    nativeAddRacePath: nativeAddRacePath(native, countryCode),
  };
}

export function raceDomainForRoute(routePath, context) {
  const parts = String(routePath).split('/').filter(Boolean);
  if (parts.length === 2 && context.nativeRaceFolders.has(parts[0])) return parts[1];
  if (parts.length === 3 && parts[0] === 'en' && context.englishRaceFolders.has(parts[1])) return parts[2];
  return null;
}

export function classifySitemapGroup(routePath, context) {
  const parts = String(routePath).split('/').filter(Boolean);
  if (parts[0] === 'en') return 'en';
  if (parts.length === 2 && context.nativeRaceFolders.has(parts[0])) return 'races';
  if (
    routePath === context.nativeListPath ||
    routePath.startsWith(context.nativeListPath) ||
    routePath === '/neighbors/' ||
    routePath.startsWith('/neighbors/')
  ) {
    return 'calendars';
  }
  return 'static';
}

function readJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return Array.isArray(parsed) ? parsed : [];
}

function finalRacesPath(countriesRoot, countryCode) {
  const dir = path.join(countriesRoot, countryCode);
  const withNeighbors = path.join(dir, 'final_races_w_neighbors.json');
  if (fs.existsSync(withNeighbors)) return withNeighbors;
  return path.join(dir, 'final_races.json');
}

/**
 * Races the built pages used. A build snapshot wins for displayed dates.
 * `content_changed_at` is filled from final_races.json when the snapshot
 * payload was slimmed by the page view.
 */
export function loadRacesByDomain({ countriesRoot, countryCode, snapshotDir }) {
  const jsonRaces = readJsonArray(finalRacesPath(countriesRoot, countryCode));
  const jsonByDomain = new Map(jsonRaces.filter((race) => race?.domain_name).map((race) => [race.domain_name, race]));

  let rows = null;
  if (snapshotDir) {
    const snapshotPath = path.join(snapshotDir, `${countryCode}.json`);
    if (fs.existsSync(snapshotPath)) {
      const parsed = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
      if (Array.isArray(parsed.rows) && parsed.rows.length > 0) rows = parsed.rows;
    }
  }

  const map = new Map();
  if (rows) {
    for (const row of rows) {
      if (!row?.domain_name) continue;
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const json = jsonByDomain.get(row.domain_name);
      map.set(row.domain_name, {
        ...payload,
        domain_name: row.domain_name,
        race_dates: row.race_dates ?? payload.race_dates ?? [],
        is_series: payload.is_series === true || json?.is_series === true,
        content_changed_at: payload.content_changed_at ?? json?.content_changed_at ?? null,
        created_date: payload.created_date ?? json?.created_date ?? null,
        supplied_at: payload.supplied_at ?? json?.supplied_at ?? null,
      });
    }
    return map;
  }

  for (const [domain, race] of jsonByDomain) map.set(domain, race);
  return map;
}

export function planSitemapEntries({ paths, racesByDomain, context, baseUrl, today = todayIsoUtc() }) {
  const entries = [];
  let skippedPast = 0;
  for (const routePath of paths) {
    const domain = raceDomainForRoute(routePath, context);
    const race = domain ? racesByDomain.get(domain) : null;
    if (race && racePageIsPast(race, today)) {
      skippedPast += 1;
      continue;
    }
    const url = routePath === '/' ? `${baseUrl}/` : `${baseUrl}${routePath}`;
    entries.push({
      url,
      routePath,
      group: classifySitemapGroup(routePath, context),
      lastmod: race ? contentChangedOn(race) : null,
    });
  }
  return { entries, skippedPast };
}

export function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildUrlsetXml(entries) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const entry of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${xmlEscape(entry.url)}</loc>`);
    if (entry.lastmod) lines.push(`    <lastmod>${entry.lastmod}</lastmod>`);
    lines.push('  </url>');
  }
  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

export function buildSitemapIndexXml(baseUrl, children) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const child of children) {
    lines.push('  <sitemap>');
    lines.push(`    <loc>${xmlEscape(`${baseUrl}/${child.file}`)}</loc>`);
    if (child.lastmod) lines.push(`    <lastmod>${child.lastmod}</lastmod>`);
    lines.push('  </sitemap>');
  }
  lines.push('</sitemapindex>');
  return `${lines.join('\n')}\n`;
}

export function groupSitemapEntries(entries, groups = SITEMAP_GROUPS) {
  const grouped = new Map(groups.map(([group]) => [group, []]));
  for (const entry of entries) {
    const bucket = grouped.get(entry.group) ?? grouped.get('static');
    bucket.push(entry);
  }
  for (const bucket of grouped.values()) {
    bucket.sort((left, right) => left.url.localeCompare(right.url));
  }
  return grouped;
}

export function newestLastmod(entries) {
  const dates = entries.map((entry) => entry.lastmod).filter(Boolean);
  dates.sort();
  return dates.at(-1) ?? null;
}

function pathnameOf(url) {
  const value = new URL(url, 'https://placeholder.invalid');
  const pathName = value.pathname || '/';
  if (pathName.endsWith('.xml')) return pathName;
  return pathName.endsWith('/') ? pathName : `${pathName}/`;
}

/** Page paths listed in a sitemap index, or in a single urlset. */
export function readPublishedRoutePaths(distDir) {
  const indexXml = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf8');
  const locs = (xml) => [...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => pathnameOf(match[1]));
  if (!indexXml.includes('<sitemapindex')) return locs(indexXml);
  const paths = [];
  for (const childPath of locs(indexXml)) {
    const fileName = childPath.split('/').filter(Boolean).pop();
    const filePath = path.join(distDir, fileName);
    if (!fileName || !fs.existsSync(filePath)) continue;
    paths.push(...locs(fs.readFileSync(filePath, 'utf8')).filter((routePath) => !routePath.endsWith('.xml')));
  }
  return paths;
}
