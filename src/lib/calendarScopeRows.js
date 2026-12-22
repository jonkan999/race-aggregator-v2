/**
 * Full race set for one calendar scope, shared by the visible link index and
 * the build check. Interactive pagination stays at RACE_LIST_PAGE_SIZE; this
 * list is the crawlable, visible index of the same scope.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadIndexYaml } from './content';
import {
  calendarScopeManifestFile,
  normalizeCalendarPathname,
} from './calendarScopeManifest.js';
import {
  getBrowseCategoryEntries,
  getIndexableBrowseCategoryEntries,
  getBrowseCityRows,
  getBrowseNeighboringRows,
  getBrowseOverviewData,
  getCategorySnapshot,
  getLocalNeighboringRaceEntries,
  getScopedRaceTypeEntries,
} from './raceBrowse';
import { getMarketRouteTargets } from './marketRouteTargets';
import { resolveRaceDetailHref } from './marketRoutes';
import { defaultUpcomingRaceListFilters, getRaceListScopeRows, getRaceListSnapshot } from './raceListSsg';
import { compareRaceRowsByRelevantDate, upcomingWindowEnd, upcomingWindowStart } from './upcomingRaceWindow';

/** Root and county/region pages keep a short upcoming sample, not every race. */
export const BROAD_SCOPE_RACE_CAP = 150;

export function isBroadCalendarScope(kind) {
  return kind === 'country' || kind === 'county';
}

export function uniqueScopeRows(rows) {
  const seen = new Set();
  const unique = [];
  for (const row of rows ?? []) {
    const id = typeof row?.domain_name === 'string' ? row.domain_name.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(row);
  }
  return unique;
}

async function categoryBySlug(countryCode, locale, categorySlug) {
  const slug = String(categorySlug ?? '').trim();
  if (!slug) throw new Error(`Calendar category scope is missing a slug (${countryCode}, ${locale})`);
  const content = loadIndexYaml(countryCode, locale);
  const categories = await getBrowseCategoryEntries({ countryCode, locale, content });
  const category = categories.find((entry) => entry.slug === slug);
  if (!category) {
    throw new Error(`No ${locale} category "${slug}" for market ${countryCode}`);
  }
  return category;
}

export async function loadCalendarScopeRows(query) {
  const countryCode = String(query.countryCode ?? '').trim().toLowerCase();
  const locale = query.locale === 'en' ? 'en' : 'native';
  const kind = String(query.kind ?? '').trim();
  const county = String(query.county ?? '').trim();
  const month = String(query.month ?? '').trim();
  const city = String(query.city ?? '').trim();
  const raceType = String(query.raceType ?? '').trim();
  const categorySlug = String(query.categorySlug ?? '').trim();
  const neighbor = String(query.neighbor ?? '').trim();
  const upcoming = defaultUpcomingRaceListFilters();

  let rows;
  switch (kind) {
    case 'country':
      rows = (await getRaceListScopeRows(countryCode, upcoming)).rows;
      break;
    case 'county':
      rows = (await getRaceListScopeRows(countryCode, { ...upcoming, county })).rows;
      break;
    case 'month':
      rows = (
        await getRaceListScopeRows(countryCode, {
          ...upcoming,
          month: Number.parseInt(month, 10),
        })
      ).rows;
      break;
    case 'race_type':
      rows = (await getRaceListScopeRows(countryCode, { ...upcoming, raceType })).rows;
      break;
    case 'county_type':
      rows = (await getRaceListScopeRows(countryCode, { ...upcoming, county, raceType })).rows;
      break;
    case 'month_type':
      rows = (
        await getRaceListScopeRows(countryCode, {
          ...upcoming,
          month: Number.parseInt(month, 10),
          raceType,
        })
      ).rows;
      break;
    case 'city':
      rows = await getBrowseCityRows(countryCode, city);
      break;
    case 'neighbor':
      rows = await getBrowseNeighboringRows(countryCode, neighbor);
      break;
    case 'category': {
      const category = await categoryBySlug(countryCode, locale, categorySlug);
      rows = (await getCategorySnapshot({ countryCode, category })).rows;
      break;
    }
    case 'category_type': {
      const category = await categoryBySlug(countryCode, locale, categorySlug);
      const snapshot = await getCategorySnapshot({ countryCode, category });
      const wanted = raceType.toLowerCase();
      rows = snapshot.rows.filter((row) => (row.race_type?.trim().toLowerCase() ?? '') === wanted);
      break;
    }
    default:
      throw new Error(`Unknown calendar scope kind "${kind}"`);
  }

  return uniqueScopeRows(rows);
}

export function sortScopeRows(rows) {
  const start = upcomingWindowStart();
  const end = upcomingWindowEnd();
  return rows.slice().sort((left, right) => compareRaceRowsByRelevantDate(left, right, start, end));
}

/** Full list on city, leaf, and other narrow scopes. Root and county stay capped. */
export function rowsForScopeIndex(rows, kind) {
  const sorted = sortScopeRows(rows);
  if (!isBroadCalendarScope(kind)) return sorted;
  return sorted.slice(0, BROAD_SCOPE_RACE_CAP);
}

function childLink(entry) {
  const href = String(entry?.href ?? '').trim();
  const label = String(entry?.label ?? '').trim();
  const count = Number(entry?.count ?? 0);
  if (!href || !label || !Number.isFinite(count) || count <= 0) return null;
  return { href, label, count };
}

function dedupeChildLinks(entries) {
  const seen = new Set();
  const links = [];
  for (const entry of entries) {
    const link = childLink(entry);
    if (!link || seen.has(link.href)) continue;
    seen.add(link.href);
    links.push(link);
  }
  return links.sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
}

async function loadChildScopeLinks(query) {
  const countryCode = String(query.countryCode ?? '').trim().toLowerCase();
  const locale = query.locale === 'en' ? 'en' : 'native';
  const kind = String(query.kind ?? '').trim();
  if (!isBroadCalendarScope(kind)) return [];
  const content = loadIndexYaml(countryCode, locale);
  const overview = await getBrowseOverviewData({ countryCode, locale, content });

  if (kind === 'country') {
    const neighbors = await getLocalNeighboringRaceEntries({ countryCode, locale, content });
    return dedupeChildLinks([
      ...overview.counties,
      ...overview.cities,
      ...overview.months,
      ...overview.types,
      ...overview.categories,
      ...neighbors,
    ]);
  }

  const countyKey = String(query.county ?? '').trim();
  const county = overview.counties.find((entry) => entry.key === countyKey);
  if (!county) return [];
  const snapshot = await getRaceListSnapshot(countryCode, {
    ...defaultUpcomingRaceListFilters(),
    county: county.key,
  });
  const typeEntries = getScopedRaceTypeEntries({
    rows: snapshot.rows,
    countryCode,
    locale,
    content,
    scopeKind: 'county',
    scopeLabel: county.label,
    scopeHref: county.href,
  });
  const cities = [];
  for (const city of overview.cities) {
    if (city.slug === county.slug) continue;
    const cityRows = await getBrowseCityRows(countryCode, city.key);
    const count = cityRows.filter((row) => (row.county ?? '') === county.key).length;
    if (count > 0) cities.push({ href: city.href, label: city.label, count });
  }
  return dedupeChildLinks([...typeEntries, ...cities]);
}

export async function buildCalendarScopeIndex(query) {
  const kind = String(query.kind ?? '').trim();
  const scopeRows = sortScopeRows(await loadCalendarScopeRows(query));
  const rows = isBroadCalendarScope(kind) ? scopeRows.slice(0, BROAD_SCOPE_RACE_CAP) : scopeRows;
  const childLinks = await loadChildScopeLinks(query);
  return { rows, childLinks, scopeSize: scopeRows.length, broad: isBroadCalendarScope(kind) };
}

export async function listNativeScopeQueries(countryCode) {
  const locale = 'native';
  const content = loadIndexYaml(countryCode, locale);
  const overview = await getBrowseOverviewData({ countryCode, locale, content });
  const categories = await getIndexableBrowseCategoryEntries({ countryCode, locale, content });
  const neighbors = await getLocalNeighboringRaceEntries({ countryCode, locale, content });
  const typeOptions = content.type_options ?? {};
  const queries = [{ countryCode, locale, kind: 'country' }];

  for (const county of overview.counties) {
    queries.push({ countryCode, locale, kind: 'county', county: county.key });
    const snapshot = await getRaceListSnapshot(countryCode, {
      ...defaultUpcomingRaceListFilters(),
      county: county.key,
    });
    for (const typeEntry of getScopedRaceTypeEntries({
      rows: snapshot.rows,
      countryCode,
      locale,
      content,
      scopeKind: 'county',
      scopeLabel: county.label,
      scopeHref: county.href,
    })) {
      queries.push({
        countryCode,
        locale,
        kind: 'county_type',
        county: county.key,
        raceType: typeEntry.key,
      });
    }
  }

  for (const month of overview.months) {
    queries.push({ countryCode, locale, kind: 'month', month: month.key });
    const snapshot = await getRaceListSnapshot(countryCode, {
      ...defaultUpcomingRaceListFilters(),
      month: Number.parseInt(month.key, 10),
    });
    for (const typeEntry of getScopedRaceTypeEntries({
      rows: snapshot.rows,
      countryCode,
      locale,
      content,
      scopeKind: 'month',
      scopeLabel: month.label,
      scopeHref: month.href,
    })) {
      queries.push({
        countryCode,
        locale,
        kind: 'month_type',
        month: month.key,
        raceType: typeEntry.key,
      });
    }
  }

  for (const city of overview.cities) {
    queries.push({ countryCode, locale, kind: 'city', city: city.key });
  }
  for (const typeEntry of overview.types) {
    queries.push({ countryCode, locale, kind: 'race_type', raceType: typeEntry.key });
  }
  for (const category of categories) {
    queries.push({ countryCode, locale, kind: 'category', categorySlug: category.slug });
    for (const typeLink of category.allTypes ?? []) {
      const raceTypeKey = Object.entries(typeOptions).find(([, label]) => label === typeLink.label)?.[0];
      if (!raceTypeKey) continue;
      queries.push({
        countryCode,
        locale,
        kind: 'category_type',
        categorySlug: category.slug,
        raceType: raceTypeKey,
      });
    }
  }
  for (const neighbor of neighbors) {
    queries.push({ countryCode, locale, kind: 'neighbor', neighbor: neighbor.key });
  }
  return queries;
}

export async function linkedRaceIdsForMarket(countryCode) {
  const linked = new Set();
  for (const query of await listNativeScopeQueries(countryCode)) {
    const index = await buildCalendarScopeIndex(query);
    for (const row of index.rows) linked.add(row.domain_name);
  }
  return linked;
}

export function linksForScopeRows(rows, args) {
  const { countryCode, locale, content } = args;
  const racePageFolder = String(content.race_page_folder_name ?? 'loppsidor');
  const marketRouteTargets = getMarketRouteTargets();
  return uniqueScopeRows(rows).map((row) => ({
    id: row.domain_name,
    href: resolveRaceDetailHref({
      hostCountryCode: countryCode,
      routeLocale: locale === 'en' ? 'en' : 'native',
      localRacePageFolder: racePageFolder,
      row,
      marketRouteTargets,
    }),
  }));
}

export function rememberCalendarScope(entry) {
  const pathname = normalizeCalendarPathname(entry.pathname);
  const record = {
    pathname,
    countryCode: String(entry.countryCode ?? '').trim().toLowerCase(),
    locale: entry.locale === 'en' ? 'en' : 'native',
    kind: String(entry.kind ?? ''),
    county: String(entry.county ?? ''),
    month: String(entry.month ?? ''),
    city: String(entry.city ?? ''),
    raceType: String(entry.raceType ?? ''),
    categorySlug: String(entry.categorySlug ?? ''),
    neighbor: String(entry.neighbor ?? ''),
    raceIds: Array.isArray(entry.raceIds) ? entry.raceIds : [],
    childHrefs: Array.isArray(entry.childHrefs) ? entry.childHrefs : [],
  };
  const file = calendarScopeManifestFile(pathname);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record)}\n`);
  return record;
}
