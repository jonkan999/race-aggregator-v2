// Native ↔ English calendar alternates.
//
// Match by a stable key (raw county, month number, city label, race-type key, category
// distance/type identity), then return that locale's generated href. Slugs are not portable:
// juni/june, landsvag/road, hovedstaden/capital-region.
//
// Return undefined when the other locale does not generate that page. Pointing at the calendar
// root instead would not be reciprocal: the root's native hreflang is the native root.
// A race-type × category URL that collapses to the category page (native backyard-ultra) is not
// a separate page, so it is not an alternate of the English leaf.
//
// Synonym category labels collapse to one native URL before this lookup (Norway
// halvmaraton, not half-marathon). That URL is the one English hreflangs back to.

import type { Locale } from './content';
import { hasEnglishMerge, loadIndexYaml } from './content';
import {
  findMatchingBrowseCategory,
  getBrowseCategoryEntries,
  getBrowseNeighboringEntries,
  getBrowseNeighboringIndexHref,
  getBrowseOverviewData,
  getCategoryPageHref,
  getCategoryTypePageHref,
  getScopedRaceTypeEntries,
  qualifiedCityAliases,
  type BrowseCategoryEntry,
} from './raceBrowse';
import { defaultUpcomingRaceListFilters, getRaceListSnapshot } from './raceListSsg';

export type CalendarAlternateQuery =
  | { kind: 'county'; key: string }
  | { kind: 'month'; key: string }
  | { kind: 'city'; key: string }
  | { kind: 'race-type'; key: string }
  | { kind: 'category'; category: BrowseCategoryEntry }
  | { kind: 'county-type'; countyKey: string; raceTypeKey: string }
  | { kind: 'month-type'; monthKey: string; raceTypeKey: string }
  | { kind: 'category-type'; category: BrowseCategoryEntry; raceTypeKey: string }
  | { kind: 'neighboring-index' }
  | { kind: 'neighboring-country'; key: string };

function foldScopeKey(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
}

function scopeKeysMatch(left: string, right: string, countryCode: string): boolean {
  if (left === right) return true;
  if (foldScopeKey(left) === foldScopeKey(right)) return true;
  const leftAliases = new Set(qualifiedCityAliases(countryCode, left).map(foldScopeKey));
  return qualifiedCityAliases(countryCode, right).some((alias) => leftAliases.has(foldScopeKey(alias)));
}

function findCityScopeHref(
  overview: Awaited<ReturnType<typeof getBrowseOverviewData>>,
  key: string,
  countryCode: string,
): string | undefined {
  const city = overview.cities.find(
    (item) => item.key === key || scopeKeysMatch(item.key, key, countryCode),
  );
  if (city) return city.href;
  const overlap = overview.regionCityOverlaps.find(
    (pair) => pair.city.key === key || scopeKeysMatch(pair.city.key, key, countryCode),
  );
  if (overlap) return overlap.county.href;
  const folded = foldScopeKey(key);
  const county = overview.counties.find(
    (item) =>
      item.key === key ||
      foldScopeKey(item.key) === folded ||
      foldScopeKey(item.label) === folded ||
      scopeKeysMatch(item.key, key, countryCode) ||
      scopeKeysMatch(item.label, key, countryCode),
  );
  return county?.href;
}

function findCountyScopeHref(
  overview: Awaited<ReturnType<typeof getBrowseOverviewData>>,
  key: string,
  countryCode: string,
): string | undefined {
  const county = overview.counties.find(
    (item) => item.key === key || scopeKeysMatch(item.key, key, countryCode),
  );
  if (county) return county.href;
  const folded = foldScopeKey(key);
  const city = overview.cities.find(
    (item) =>
      item.key === key ||
      foldScopeKey(item.key) === folded ||
      foldScopeKey(item.label) === folded ||
      scopeKeysMatch(item.key, key, countryCode) ||
      scopeKeysMatch(item.label, key, countryCode),
  );
  if (city) return city.href;
  const overlap = overview.regionCityOverlaps.find(
    (pair) =>
      pair.county.key === key ||
      foldScopeKey(pair.city.key) === folded ||
      scopeKeysMatch(pair.county.key, key, countryCode) ||
      scopeKeysMatch(pair.city.key, key, countryCode),
  );
  return overlap?.county.href;
}

function sameCalendarPath(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const path = value.trim();
    if (!path) return '';
    return path.endsWith('/') ? path : `${path}/`;
  };
  return normalize(left) === normalize(right);
}

async function resolveCalendarHref(args: {
  countryCode: string;
  targetLocale: Locale;
  query: CalendarAlternateQuery;
}): Promise<string | undefined> {
  const { countryCode, targetLocale, query } = args;
  if (targetLocale === 'en' && !hasEnglishMerge(countryCode)) return undefined;

  const content = loadIndexYaml(countryCode, targetLocale);

  if (query.kind === 'neighboring-index') {
    return getBrowseNeighboringIndexHref(countryCode, targetLocale, content);
  }

  if (query.kind === 'neighboring-country') {
    const entries = await getBrowseNeighboringEntries({
      countryCode,
      locale: targetLocale,
      content,
    });
    return entries.find((item) => item.key === query.key)?.href;
  }

  if (query.kind === 'city' || query.kind === 'county') {
    const overview = await getBrowseOverviewData({ countryCode, locale: targetLocale, content });
    return query.kind === 'city'
      ? findCityScopeHref(overview, query.key, countryCode)
      : findCountyScopeHref(overview, query.key, countryCode);
  }

  if (query.kind === 'month' || query.kind === 'race-type') {
    const overview = await getBrowseOverviewData({ countryCode, locale: targetLocale, content });
    const list = query.kind === 'month' ? overview.months : overview.types;
    return list.find((item) => item.key === query.key)?.href;
  }

  if (query.kind === 'category') {
    const categories = await getBrowseCategoryEntries({
      countryCode,
      locale: targetLocale,
      content,
    });
    const match = findMatchingBrowseCategory(categories, query.category);
    if (!match) return undefined;
    // A category slug can equal a race-type slug (native Backyard Ultra). That URL is rendered
    // as the type page, which already pairs with the other language's type page.
    const overview = await getBrowseOverviewData({ countryCode, locale: targetLocale, content });
    if (overview.types.some((type) => type.href === match.href)) return undefined;
    return match.href;
  }

  if (query.kind === 'county-type' || query.kind === 'month-type') {
    const overview = await getBrowseOverviewData({ countryCode, locale: targetLocale, content });
    const scope =
      query.kind === 'county-type'
        ? overview.counties.find((item) => item.key === query.countyKey)
        : overview.months.find((item) => item.key === query.monthKey);
    if (!scope) return undefined;

    // Same first page getStaticPaths uses, so the href is a page that is actually emitted.
    const snapshot = await getRaceListSnapshot(
      countryCode,
      query.kind === 'county-type'
        ? { ...defaultUpcomingRaceListFilters(), county: query.countyKey }
        : { ...defaultUpcomingRaceListFilters(), month: Number.parseInt(query.monthKey, 10) },
    );
    return getScopedRaceTypeEntries({
      rows: snapshot.rows,
      countryCode,
      locale: targetLocale,
      content,
      scopeKind: query.kind === 'county-type' ? 'county' : 'month',
      scopeLabel: scope.label,
      scopeHref: scope.href,
    }).find((item) => item.key === query.raceTypeKey)?.href;
  }

  const categories = await getBrowseCategoryEntries({
    countryCode,
    locale: targetLocale,
    content,
  });
  const match = findMatchingBrowseCategory(categories, query.category);
  if (!match) return undefined;

  const href = getCategoryTypePageHref({
    countryCode,
    locale: targetLocale,
    content,
    categorySlug: match.slug,
    raceTypeKey: query.raceTypeKey,
  });
  const categoryHref = getCategoryPageHref({
    countryCode,
    locale: targetLocale,
    content,
    categorySlug: match.slug,
  });
  if (href === categoryHref) return undefined;
  if (!match.allTypes.some((type) => type.href === href)) return undefined;
  return href;
}

export async function getCalendarAlternateHref(args: {
  countryCode: string;
  targetLocale: Locale;
  query: CalendarAlternateQuery;
  /** This page's own path. The alternate is returned only when the other page points back here. */
  currentHref: string;
}): Promise<string | undefined> {
  const candidate = await resolveCalendarHref({
    countryCode: args.countryCode,
    targetLocale: args.targetLocale,
    query: args.query,
  });
  if (!candidate) return undefined;

  const sourceLocale: Locale = args.targetLocale === 'en' ? 'native' : 'en';
  const back = await resolveCalendarHref({
    countryCode: args.countryCode,
    targetLocale: sourceLocale,
    query: args.query,
  });
  if (!back || !sameCalendarPath(back, args.currentHref)) return undefined;
  return candidate;
}
