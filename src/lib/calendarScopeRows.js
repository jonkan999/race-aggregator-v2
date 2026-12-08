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
import { getBrowseCategoryEntries, getBrowseCityRows, getBrowseNeighboringRows, getCategorySnapshot } from './raceBrowse';
import { getMarketRouteTargets } from './marketRouteTargets';
import { resolveRaceDetailHref } from './marketRoutes';
import { defaultUpcomingRaceListFilters, getRaceListScopeRows } from './raceListSsg';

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
  };
  const file = calendarScopeManifestFile(pathname);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record)}\n`);
  return record;
}
