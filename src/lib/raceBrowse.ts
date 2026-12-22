import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveMarketDataRoot } from './market';
import type { CategoryFilterOption } from './categoryFilterOptions';
import {
  categoryFilterOptionsFromYaml,
  categorySynonymRetirements,
  englishBackyardRaceTypeCategoryOption,
  isCollapsedEnglishBackyardRaceTypeCategory,
} from './categoryFilterOptions';
import {
  getBrowseSeoIndexingPolicy,
  isBrowseCombinationAllowed,
  isRedundantTypeCategoryCombination,
  isBrowseStandaloneAllowed,
} from './browseSeoIndexing.js';
import { cityNamesMatch } from './cityNames';
import type { IndexYaml, Locale } from './content';
import { compareBrowseMonthKeys } from './browseMonthOrder.js';
import {
  countUpcomingDomesticRacesFromLocalJson,
  getNeighborMarketRaceListHref,
  listEnabledNeighborMarketCodes,
  neighborCountryLabel,
} from './neighborMarkets';
import { getNeighboringCountryOptions } from './neighboringCountryOptions';
import { primaryRaceImageUrl } from './raceCardDisplay';
import { normalizeQualifiedCitiesFromParsed } from './qualifiedCitiesParse.js';
import {
  getAllRaceListRows,
  type RaceListSnapshotFilters,
} from './raceListSsg';
import { getMarketRouteTargets } from './marketRouteTargets';
import {
  getNeighboringCountryPath,
  getNeighboringIndexPath,
  resolveRaceDetailHref,
} from './marketRoutes';
import { isDomesticOrigin } from './neighboringSelection';
import { pickTranslation, type RaceListRow } from './raceListRow';
import { filterRowsToUpcomingWindow } from './upcomingRaceWindow';
import { hasEnglishMerge, loadIndexYaml, localeBasePrefix, raceListSlug, slugify } from './content';
import { rowMatchesDistanceRange } from './raceDistances.js';
import { locationForLocale } from './locationLabel.js';
import {
  findRegionCitySlugOverlaps,
  listRegionCityOverlapRedirects,
  mergedRegionCitySlugs,
  regionCityOverlapRedirectRows,
  type RegionCitySlugOverlap,
} from './regionCityOverlap';

export const BROWSE_CATEGORIES_SEGMENT = 'categories';
export const BROWSE_TYPES_SEGMENT = 'types';
export const BROWSE_COUNTIES_SEGMENT = 'counties';
export const BROWSE_MONTHS_SEGMENT = 'months';
export const BROWSE_CITIES_SEGMENT = 'cities';
export const BROWSE_NEIGHBORING_SEGMENT = 'neighboring';

export {
  findRegionCitySlugOverlaps,
  listRegionCityOverlapRedirects,
  type RegionCitySlugOverlap,
};

const BROWSE_CITY_LIMIT = 36;

export type BrowseCategoryEntry = {
  label: string;
  slug: string;
  count: number;
  href: string;
  option: CategoryFilterOption;
  allTypes: Array<{ label: string; count: number; href: string }>;
  topTypes: Array<{ label: string; count: number; href: string }>;
};

function categoryIdentity(option: CategoryFilterOption): string {
  return option.kind === 'type'
    ? `type:${option.raceType}`
    : `distance:${option.minKm}:${option.maxKm}`;
}

/** English distance categories use stable keys (half_marathon), not localized YAML labels (Půlmaraton). */
function categorySlugForLocale(countryCode: string, locale: Locale, option: CategoryFilterOption): string {
  if (locale === 'en' && option.kind === 'distance') {
    return slugify(option.key.replace(/_/g, ' '), countryCode);
  }
  return slugify(option.label, countryCode);
}

export type BrowseOverviewSectionEntry = {
  key: string;
  label: string;
  slug: string;
  href: string;
  count: number;
};

export type BrowseOverviewData = {
  categories: BrowseOverviewSectionEntry[];
  types: BrowseOverviewSectionEntry[];
  counties: BrowseOverviewSectionEntry[];
  months: BrowseOverviewSectionEntry[];
  cities: BrowseOverviewSectionEntry[];
  neighboring: BrowseOverviewSectionEntry[];
  /** County/city calendar pairs with the same slug; the city URL 308s to the county URL. */
  regionCityOverlaps: RegionCitySlugOverlap[];
  /** English city calendars retired when native merges that city into a same-slug county page. */
  crossLocaleCityRedirects: Array<{ source: string; destination: string; permanent: true }>;
};

export type BrowseNavigationEntry = {
  label: string;
  href: string;
  count: number;
};

export type BrowseScopedRaceTypeEntry = {
  key: string;
  label: string;
  slug: string;
  href: string;
  count: number;
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const countriesRoot = resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
const browseCategoryEntriesCache = new Map<string, Promise<BrowseCategoryEntry[]>>();
const browseCategoryEntriesRawCache = new Map<string, Promise<BrowseCategoryEntry[]>>();
const browseNeighboringEntriesCache = new Map<string, Promise<BrowseOverviewSectionEntry[]>>();
const browseOverviewDataCache = new Map<string, Promise<BrowseOverviewData>>();
const browseCityRowsCache = new Map<string, Promise<RaceListRow[]>>();
const browseNeighboringRowsCache = new Map<string, Promise<RaceListRow[]>>();
const qualifiedCitiesCache = new Map<string, QualifiedCity[]>();

type QualifiedCity = {
  label: string;
  aliases: string[];
  nearbyRaceCount: number;
  countyKey: string;
};

function distanceFilterPath(countryCode: string): string {
  return path.join(countriesRoot, countryCode, 'distance_filter.yaml');
}

function qualifiedCitiesPath(countryCode: string): string {
  return path.join(countriesRoot, countryCode, 'qualified_cities.yaml');
}

function browseBasePath(countryCode: string, locale: Locale, content: IndexYaml): string {
  const listSlug = raceListSlug(content, countryCode);
  const browseSlug = slugify(String(content.browse_by_category?.button ?? ''), countryCode);
  return `${localeBasePrefix(countryCode, locale)}${listSlug}/${browseSlug}`;
}

function raceListBasePath(countryCode: string, locale: Locale, content: IndexYaml): string {
  const listSlug = raceListSlug(content, countryCode);
  return `${localeBasePrefix(countryCode, locale)}${listSlug}/`;
}

export function nativeRaceTypeSlugSource(content: IndexYaml, raceTypeKey: string): string {
  const typeSlugSource = (content.type_slug_source as Record<string, string> | undefined) ?? {};
  const override = typeSlugSource[raceTypeKey]?.trim();
  if (override) return override;
  const typeOptions = (content.type_options as Record<string, string> | undefined) ?? {};
  return typeOptions[raceTypeKey] ?? raceTypeKey;
}

export function raceTypeSlug(countryCode: string, locale: Locale, content: IndexYaml, raceTypeKey: string): string {
  if (locale === 'en') {
    return slugify(raceTypeKey, countryCode);
  }
  return slugify(nativeRaceTypeSlugSource(content, raceTypeKey), countryCode);
}

export function findRaceTypeKeyBySlug(
  countryCode: string,
  locale: Locale,
  content: IndexYaml,
  slug: string,
): string | undefined {
  const typeOptions = (content.type_options as Record<string, string> | undefined) ?? {};
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) return undefined;
  for (const key of Object.keys(typeOptions)) {
    if (raceTypeSlug(countryCode, locale, content, key) === normalizedSlug) {
      return key.trim().toLowerCase();
    }
  }
  return undefined;
}

function allCountiesSlug(countryCode: string, content: IndexYaml): string {
  return slugify(String(content.county_label_text ?? ''), countryCode);
}

function citiesFolderSlug(countryCode: string, content: IndexYaml): string {
  return slugify(
    String(content.seo_cities_folder_name ?? content.browse_by_category?.cities ?? ''),
    countryCode,
  );
}

export function getRaceListBaseHref(countryCode: string, locale: Locale, content: IndexYaml): string {
  return raceListBasePath(countryCode, locale, content);
}

export function getBrowseOverviewHref(countryCode: string, locale: Locale, content: IndexYaml): string {
  return `${browseBasePath(countryCode, locale, content)}/`;
}

export function getBrowseCategoriesIndexHref(
  countryCode: string,
  locale: Locale,
  content: IndexYaml,
): string {
  return `${browseBasePath(countryCode, locale, content)}/${BROWSE_CATEGORIES_SEGMENT}/`;
}

export function getBrowseNeighboringIndexHref(
  countryCode: string,
  locale: Locale,
  _content: IndexYaml,
): string {
  return getNeighboringIndexPath(countryCode, locale);
}

export function getBrowseScopePageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  segment: string;
  slug: string;
}): string {
  const { countryCode, locale, content, segment, slug } = args;
  return `${browseBasePath(countryCode, locale, content)}/${segment}/${slug}/`;
}

export function getBrowseTypePageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  raceTypeKey: string;
}): string {
  return `${raceListBasePath(args.countryCode, args.locale, args.content)}${allCountiesSlug(
    args.countryCode,
    args.content,
  )}/${raceTypeSlug(args.countryCode, args.locale, args.content, args.raceTypeKey)}/`;
}

export function getBrowseCountyPageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  countyLabel: string;
}): string {
  return `${raceListBasePath(args.countryCode, args.locale, args.content)}${slugify(
    args.countyLabel,
    args.countryCode,
  )}/`;
}

export function getBrowseMonthPageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  monthLabel: string;
}): string {
  return `${raceListBasePath(args.countryCode, args.locale, args.content)}${slugify(
    args.monthLabel,
    args.countryCode,
  )}/`;
}

export function getBrowseCityPageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  cityLabel: string;
}): string {
  return `${raceListBasePath(args.countryCode, args.locale, args.content)}${citiesFolderSlug(
    args.countryCode,
    args.content,
  )}/${slugify(args.cityLabel, args.countryCode)}/`;
}

export function getBrowseNeighboringCountryPageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  neighborCountryCode: string;
}): string {
  return getNeighboringCountryPath({
    countryCode: args.countryCode,
    locale: args.locale,
    neighborCountryCode: args.neighborCountryCode,
  });
}

function categorySlugAliases(countryCode: string, content: IndexYaml): Map<string, string> {
  const verbose = content.verbose_local_distance_mapping as Record<string, unknown> | undefined;
  const aliases = new Map<string, string>();
  for (const { option, survivor } of categorySynonymRetirements(content.category_mapping, verbose)) {
    const from = slugify(option.label, countryCode);
    const to = slugify(survivor.label, countryCode);
    if (from && to && from !== to) aliases.set(from, to);
  }
  return aliases;
}

/** Map a retired synonym slug (native "marathon") onto the page that is actually built ("maraton"). */
export function resolveCategorySlug(countryCode: string, content: IndexYaml, categorySlug: string): string {
  const verbose = content.verbose_local_distance_mapping as Record<string, unknown> | undefined;
  const englishBackyard = englishBackyardRaceTypeCategoryOption(content.category_mapping, verbose);
  if (
    String(content.country_language_code ?? '').toLowerCase() === 'en' &&
    englishBackyard &&
    categorySlug === slugify(englishBackyard.label, countryCode)
  ) {
    return slugify('backyard', countryCode);
  }
  return categorySlugAliases(countryCode, content).get(categorySlug) ?? categorySlug;
}

function categoryPagePath(countryCode: string, locale: Locale, content: IndexYaml, categorySlug: string): string {
  return `${raceListBasePath(countryCode, locale, content)}${allCountiesSlug(
    countryCode,
    content,
  )}/${categorySlug}/`;
}

export function getCategoryPageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  categorySlug: string;
}): string {
  const { countryCode, locale, content, categorySlug } = args;
  return categoryPagePath(countryCode, locale, content, resolveCategorySlug(countryCode, content, categorySlug));
}

export function getCategoryTypePageHref(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  categorySlug: string;
  raceTypeKey: string;
}): string {
  const { countryCode, locale, content, raceTypeKey } = args;
  const categorySlug = resolveCategorySlug(countryCode, content, args.categorySlug);
  const typeSlug = raceTypeSlug(countryCode, locale, content, raceTypeKey);
  // `/x/x/` would duplicate the category page `/x/`; link to the category page instead.
  if (isRedundantTypeCategoryCombination(typeSlug, categorySlug)) {
    return getCategoryPageHref({ countryCode, locale, content, categorySlug });
  }
  return `${raceListBasePath(countryCode, locale, content)}${allCountiesSlug(
    countryCode,
    content,
  )}/${typeSlug}/${categorySlug}/`;
}

export function loadBrowseDistanceMapping(countryCode: string): {
  distance_mapping?: Record<string, string[]>;
  available_categories?: string[];
} {
  const file = distanceFilterPath(countryCode);
  if (!fs.existsSync(file)) return {};
  try {
    return (yaml.load(fs.readFileSync(file, 'utf8')) as {
      distance_mapping?: Record<string, string[]>;
      available_categories?: string[];
    }) ?? {};
  } catch {
    return {};
  }
}

function translationLocaleForContent(content: IndexYaml, locale: Locale): string {
  return locale === 'en' ? 'en' : String(content.country_language_code ?? 'sv');
}

function matchesCategory(row: RaceListRow, option: CategoryFilterOption): boolean {
  if (option.kind === 'type') {
    return (row.race_type?.trim().toLowerCase() ?? '') === option.raceType.trim().toLowerCase();
  }
  return rowMatchesDistanceRange(row, option.minKm, option.maxKm);
}

function categoryFiltersForOption(option: CategoryFilterOption): RaceListSnapshotFilters {
  if (option.kind === 'type') {
    return { raceType: option.raceType };
  }
  return {
    distanceMinKm: option.minKm,
    distanceMaxKm: option.maxKm,
  };
}

async function getBrowseCategoryEntriesRaw(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseCategoryEntry[]> {
  const { countryCode, locale, content } = args;
  const cacheKey = `${countryCode}:${locale}`;
  const cached = browseCategoryEntriesRawCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const policy = getBrowseSeoIndexingPolicy(content);
    const allRows = await getAllRaceListRows(countryCode);
    const domesticRows = filterRowsToUpcomingWindow(
      allRows.rows.filter((row) => isDomesticOrigin(row.origin_country, countryCode)),
    );
    const options = categoryFilterOptionsFromYaml(
      content.category_mapping,
      content.verbose_local_distance_mapping as Record<string, unknown> | undefined,
    ).filter((option) => !isCollapsedEnglishBackyardRaceTypeCategory(locale, option));
    const typeOptions = (content.type_options as Record<string, string> | undefined) ?? {};

    const entries = options
      .map((option) => {
        const filtered = domesticRows.filter((row) => matchesCategory(row, option));
        if (filtered.length === 0) return null;
        if (
          !isBrowseStandaloneAllowed(policy, 'category', {
            categoryKey: option.key,
            label: option.label,
            count: filtered.length,
          })
        ) {
          return null;
        }

        const typeCounts = new Map<string, number>();
        for (const row of filtered) {
          const key = row.race_type?.trim().toLowerCase();
          if (!key) continue;
          typeCounts.set(key, (typeCounts.get(key) ?? 0) + 1);
        }

        const slug = categorySlugForLocale(countryCode, locale, option);
        const href = getCategoryPageHref({
          countryCode,
          locale,
          content,
          categorySlug: slug,
        });

        const allTypes = [...typeCounts.entries()]
          .filter(
            ([typeKey, count]) =>
              !isRedundantTypeCategoryCombination(
                raceTypeSlug(countryCode, locale, content, typeKey),
                slug,
              ) &&
              isBrowseCombinationAllowed(policy, 'race_type_category', {
                raceTypeKey: typeKey,
                categoryKey: option.key,
                label: option.label,
                count,
              }),
          )
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv'))
          .map(([typeKey, count]) => ({
            label: typeOptions[typeKey] ?? typeKey,
            count,
            href: getCategoryTypePageHref({
              countryCode,
              locale,
              content,
              categorySlug: slug,
              raceTypeKey: typeKey,
            }),
          }));

        return {
          label: option.label,
          slug,
          count: filtered.length,
          href,
          option,
          allTypes,
          topTypes: allTypes.slice(0, 5),
        } satisfies BrowseCategoryEntry;
      })
      .filter((entry): entry is BrowseCategoryEntry => entry !== null);

    return entries.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv'));
  })();

  browseCategoryEntriesRawCache.set(cacheKey, pending);
  return pending;
}

/** All category hubs for navigation, hreflang resolution, and static generation. */
export async function getBrowseCategoryEntries(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseCategoryEntry[]> {
  const { countryCode, locale, content } = args;
  const cacheKey = `${countryCode}:${locale}`;
  const cached = browseCategoryEntriesCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const entries = await getBrowseCategoryEntriesRaw(args);
    // Drop English-only distance/type hubs (for example 50 miles) when the native locale has no twin.
    if (!hasEnglishMerge(countryCode) || locale !== 'en') return entries;
    const nativeContent = loadIndexYaml(countryCode, 'native');
    const nativeEntries = await getBrowseCategoryEntriesRaw({
      countryCode,
      locale: 'native',
      content: nativeContent,
    });
    const pairedIds = new Set(nativeEntries.map((entry) => categoryIdentity(entry.option)));
    return entries.filter((entry) => pairedIds.has(categoryIdentity(entry.option)));
  })();

  browseCategoryEntriesCache.set(cacheKey, pending);
  return pending;
}

const browseIndexableCategoryEntriesCache = new Map<string, Promise<BrowseCategoryEntry[]>>();

/** Category hubs that belong in the sitemap: both locales must publish the same distance/type identity. */
export async function getIndexableBrowseCategoryEntries(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseCategoryEntry[]> {
  const { countryCode, locale, content } = args;
  const cacheKey = `${countryCode}:${locale}`;
  const cached = browseIndexableCategoryEntriesCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const entries = await getBrowseCategoryEntriesRaw(args);
    if (!hasEnglishMerge(countryCode)) return entries;
    const otherLocale: Locale = locale === 'en' ? 'native' : 'en';
    const otherContent = loadIndexYaml(countryCode, otherLocale);
    const otherEntries = await getBrowseCategoryEntriesRaw({
      countryCode,
      locale: otherLocale,
      content: otherContent,
    });
    const pairedIds = new Set(otherEntries.map((entry) => categoryIdentity(entry.option)));
    return entries.filter((entry) => pairedIds.has(categoryIdentity(entry.option)));
  })();

  browseIndexableCategoryEntriesCache.set(cacheKey, pending);
  return pending;
}

function firstRaceDate(row: RaceListRow): string | null {
  if (!Array.isArray(row.race_dates)) return null;
  for (const entry of row.race_dates) {
    if (Array.isArray(entry) && typeof entry[0] === 'string' && /^\d{8}$/.test(entry[0])) {
      return entry[0];
    }
  }
  return null;
}

function formatSchemaDate(raw: string | null): string | null {
  if (!raw || raw.length !== 8) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

function absoluteUrl(baseUrl: string, path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return baseUrl ? `${baseUrl}${path}` : path;
}

function withQueryParams(
  href: string,
  params: Record<string, string | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (!value) continue;
    search.set(key, value);
  }
  const query = search.toString();
  return query ? `${href}?${query}` : href;
}

function rowPrimaryImage(row: RaceListRow): string | null {
  return primaryRaceImageUrl(row.payload);
}

function addEntryCount(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function loadQualifiedCities(countryCode: string): QualifiedCity[] {
  const cached = qualifiedCitiesCache.get(countryCode);
  if (cached) return cached;

  const file = qualifiedCitiesPath(countryCode);
  if (!fs.existsSync(file)) return [];

  try {
    const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
    const cities = normalizeQualifiedCitiesFromParsed(parsed) as QualifiedCity[];
    qualifiedCitiesCache.set(countryCode, cities);
    return cities;
  } catch {
    return [];
  }
}

function uniqueRowCities(row: RaceListRow): string[] {
  const values = new Set<string>();
  const nearestCity =
    typeof row.payload?.nearest_city === 'string' ? row.payload.nearest_city.trim() : '';
  if (nearestCity) values.add(nearestCity);
  if (Array.isArray(row.payload?.nearby_cities)) {
    for (const value of row.payload.nearby_cities) {
      if (typeof value === 'string' && value.trim()) values.add(value.trim());
    }
  }
  const location = typeof row.payload?.location === 'string' ? row.payload.location.trim() : '';
  if (location) values.add(location);
  return [...values];
}

export function rowMatchesCity(row: RaceListRow, city: string): boolean {
  const normalized = city.trim();
  if (!normalized) return false;
  return uniqueRowCities(row).some((value) => cityNamesMatch(value, normalized));
}

/** A row belongs to the city when any stored spelling matches (Warsaw and Warszawa). */
export function rowMatchesCityAliases(row: RaceListRow, cityAliases: readonly string[]): boolean {
  return cityAliases.some((city) => rowMatchesCity(row, city));
}

function rowMatchesAnyCity(row: RaceListRow, cityAliases: string[]): boolean {
  return rowMatchesCityAliases(row, cityAliases);
}

/** Qualified-city label plus original_name, or the label itself when it is not qualified. */
export function qualifiedCityAliases(countryCode: string, cityLabel: string): string[] {
  const needle = cityLabel.trim();
  if (!needle) return [];
  const match = loadQualifiedCities(countryCode).find((city) =>
    city.aliases.some((alias) => cityNamesMatch(alias, needle)),
  );
  return match ? match.aliases : [needle];
}

function firstNearestCity(row: RaceListRow): string | null {
  const value = typeof row.payload?.nearest_city === 'string' ? row.payload.nearest_city.trim() : '';
  return value || null;
}

function localNeighboringRaceCounts(rows: RaceListRow[], hostCountryCode: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const origin = row.origin_country?.trim().toLowerCase();
    if (!origin || isDomesticOrigin(origin, hostCountryCode)) continue;
    addEntryCount(counts, origin);
  }
  return counts;
}

/**
 * Local `/neighbors/{code}/` hubs that list foreign races in this market's snapshot.
 * Empty when the collector did not merge neighbor races (DK/SE today).
 */
export async function getLocalNeighboringRaceEntries(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseOverviewSectionEntry[]> {
  const { countryCode, locale, content } = args;
  const allRows = filterRowsToUpcomingWindow((await getAllRaceListRows(countryCode)).rows);
  const neighboringOptions = await getNeighboringCountryOptions({
    hostCountryCode: countryCode,
    locale,
    content,
  });
  const counts = localNeighboringRaceCounts(allRows, countryCode);

  return neighboringOptions.countries
    .map((entry) => {
      const count = counts.get(entry.code) ?? 0;
      if (count <= 0) return null;
      return {
        key: entry.code,
        label: entry.label,
        slug: slugify(entry.code, countryCode),
        href: getBrowseNeighboringCountryPageHref({
          countryCode,
          locale,
          content,
          neighborCountryCode: entry.code,
        }),
        count,
      } satisfies BrowseOverviewSectionEntry;
    })
    .filter((entry): entry is BrowseOverviewSectionEntry => entry !== null)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, locale === 'en' ? 'en' : 'sv'));
}

/**
 * SEO neighbor cards: enabled Aggregatory sibling markets from
 * `config/neighbor-markets.json`, plus any extra foreign origins in the
 * snapshot. Configured markets link to their production race-list URLs.
 */
export async function getBrowseNeighboringEntries(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseOverviewSectionEntry[]> {
  const { countryCode, locale } = args;
  const cacheKey = `${countryCode}:${locale}`;
  const cached = browseNeighboringEntriesCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const allRows = filterRowsToUpcomingWindow((await getAllRaceListRows(countryCode)).rows);
    const localCounts = localNeighboringRaceCounts(allRows, countryCode);
    const configured = listEnabledNeighborMarketCodes(countryCode);
    const extraFromData = [...localCounts.keys()].filter((code) => !configured.includes(code));
    const codes = [...configured, ...extraFromData];
    const collatorLocale = locale === 'en' ? 'en' : 'sv';

    return codes
      .map((code) => {
        const productionHref = getNeighborMarketRaceListHref({
          neighborCountryCode: code,
          locale,
        });
        const localCount = localCounts.get(code) ?? 0;
        if (!productionHref && localCount <= 0) return null;

        const count = productionHref
          ? countUpcomingDomesticRacesFromLocalJson(code)
          : localCount;

        return {
          key: code,
          label: neighborCountryLabel({
            neighborCountryCode: code,
            hostCountryCode: countryCode,
            locale,
          }),
          slug: slugify(code, countryCode),
          href:
            productionHref ??
            getBrowseNeighboringCountryPageHref({
              countryCode,
              locale,
              content: args.content,
              neighborCountryCode: code,
            }),
          count,
        } satisfies BrowseOverviewSectionEntry;
      })
      .filter((entry): entry is BrowseOverviewSectionEntry => entry !== null)
      .sort((a, b) => {
        const aConfigured = configured.indexOf(a.key);
        const bConfigured = configured.indexOf(b.key);
        if (aConfigured !== -1 && bConfigured !== -1) return aConfigured - bConfigured;
        if (aConfigured !== -1) return -1;
        if (bConfigured !== -1) return 1;
        return b.count - a.count || a.label.localeCompare(b.label, collatorLocale);
      });
  })();

  browseNeighboringEntriesCache.set(cacheKey, pending);
  return pending;
}

export async function getBrowseOverviewData(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<BrowseOverviewData> {
  const { countryCode, locale, content } = args;
  const cacheKey = `${countryCode}:${locale}`;
  const cached = browseOverviewDataCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const policy = getBrowseSeoIndexingPolicy(content);
    const allRows = await getAllRaceListRows(countryCode);
    const domesticRows = filterRowsToUpcomingWindow(
      allRows.rows.filter((row) => isDomesticOrigin(row.origin_country, countryCode)),
    );
    const countyMapping = (content.county_mapping as Record<string, string> | undefined) ?? {};
    const typeOptions = (content.type_options as Record<string, string> | undefined) ?? {};
    const monthMapping = (content.month_mapping as Record<string, string> | undefined) ?? {};

    const categoryEntries = await getBrowseCategoryEntries(args);

    const typeCounts = new Map<string, number>();
    const countyCounts = new Map<string, { label: string; count: number }>();
    const monthCounts = new Map<string, number>();
    const cityCandidateCounts = new Map<string, number>();

    for (const row of domesticRows) {
      if (row.race_type) {
        const key = row.race_type.trim().toLowerCase();
        addEntryCount(typeCounts, key);
      }

      if (row.county) {
        const existing = countyCounts.get(row.county);
        if (existing) {
          existing.count += 1;
        } else {
          countyCounts.set(row.county, {
            label: countyMapping[row.county] ?? row.county,
            count: 1,
          });
        }
      }

      const date = firstRaceDate(row);
      if (date) {
        const monthKey = date.slice(4, 6);
        const monthLabel = monthMapping[monthKey];
        if (monthLabel) addEntryCount(monthCounts, monthLabel);
      }

      const cityCandidate = firstNearestCity(row);
      if (cityCandidate) addEntryCount(cityCandidateCounts, cityCandidate);
    }

    const neighboring = await getBrowseNeighboringEntries(args);

    const qualifiedCities = loadQualifiedCities(countryCode);
    const cityEntries =
      qualifiedCities.length > 0
        ? qualifiedCities
            .map((city) => {
              const count = domesticRows.filter((row) => rowMatchesAnyCity(row, city.aliases)).length;
              if (count === 0) return null;
              if (
                !isBrowseStandaloneAllowed(policy, 'city', {
                  count,
                  isQualifiedCity: true,
                })
              ) {
                return null;
              }
              return {
                key: city.label,
                label: city.label,
                slug: slugify(city.label, countryCode),
                href: getBrowseCityPageHref({
                  countryCode,
                  locale,
                  content,
                  cityLabel: city.label,
                }),
                count,
              } satisfies BrowseOverviewSectionEntry;
            })
            .filter((entry): entry is BrowseOverviewSectionEntry => entry !== null)
        : [...cityCandidateCounts.keys()]
            .map((label) => {
              const count = domesticRows.filter((row) => rowMatchesCity(row, label)).length;
              if (count === 0) return null;
              if (
                !isBrowseStandaloneAllowed(policy, 'city', {
                  count,
                  isQualifiedCity: false,
                })
              ) {
                return null;
              }
              return {
                key: label,
                label,
                slug: slugify(label, countryCode),
                href: getBrowseCityPageHref({
                  countryCode,
                  locale,
                  content,
                  cityLabel: label,
                }),
                count,
              } satisfies BrowseOverviewSectionEntry;
            })
            .filter((entry): entry is BrowseOverviewSectionEntry => entry !== null)
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv'))
            .slice(0, BROWSE_CITY_LIMIT);

    const countyEntries = [...countyCounts.entries()]
      .filter(([, data]) => isBrowseStandaloneAllowed(policy, 'county', { count: data.count }))
      .map(([key, data]) => ({
        key,
        label: data.label,
        slug: slugify(data.label, countryCode),
        href: getBrowseCountyPageHref({
          countryCode,
          locale,
          content,
          countyLabel: data.label,
        }),
        count: data.count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv'));

    const regionCityOverlaps = findRegionCitySlugOverlaps({
      counties: countyEntries,
      cities: cityEntries,
    });
    const mergedCitySlugs = mergedRegionCitySlugs(regionCityOverlaps);
    let visibleCities = cityEntries.filter((entry) => !mergedCitySlugs.has(entry.slug));
    const crossLocaleCityRedirects: Array<{ source: string; destination: string; permanent: true }> = [];

    if (locale === 'en' && hasEnglishMerge(countryCode)) {
      const nativeContent = loadIndexYaml(countryCode, 'native');
      const nativeOverview = await getBrowseOverviewData({
        countryCode,
        locale: 'native',
        content: nativeContent,
      });
      const mergedByKey = new Map(
        nativeOverview.regionCityOverlaps.map((pair) => [pair.city.key, pair.county] as const),
      );
      visibleCities = visibleCities.filter((entry) => {
        const nativeCounty = mergedByKey.get(entry.key);
        if (!nativeCounty) return true;
        const foldedNativeCountyKey = nativeCounty.key.trim().toLocaleLowerCase();
        const englishCounty =
          countyEntries.find((county) => county.key === nativeCounty.key) ??
          countyEntries.find(
            (county) =>
              county.key.trim().toLocaleLowerCase() === foldedNativeCountyKey ||
              county.label.trim().toLocaleLowerCase() === entry.key.trim().toLocaleLowerCase(),
          );
        if (englishCounty) {
          crossLocaleCityRedirects.push(
            ...regionCityOverlapRedirectRows({
              cityHref: entry.href,
              countyHref: englishCounty.href,
            }),
          );
        }
        return false;
      });
    }

    return {
      categories: categoryEntries.map((entry) => ({
        key: entry.slug,
        label: entry.label,
        slug: entry.slug,
        href: entry.href,
        count: entry.count,
      })),
      types: [...typeCounts.entries()]
        .filter(([key, count]) =>
          isBrowseStandaloneAllowed(policy, 'race_type', {
            raceTypeKey: key,
            count,
          }),
        )
        .map(([key, count]) => ({
          key,
          label: typeOptions[key] ?? key,
          slug: raceTypeSlug(countryCode, locale, content, key),
          href: getBrowseTypePageHref({
            countryCode,
            locale,
            content,
            raceTypeKey: key,
          }),
          count,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv')),
      counties: countyEntries,
      months: [...monthCounts.entries()]
        .filter(([, count]) => isBrowseStandaloneAllowed(policy, 'month', { count }))
        .map(([label, count]) => ({
          key: Object.entries(monthMapping).find(([, monthLabel]) => monthLabel === label)?.[0] ?? label,
          label,
          slug: slugify(label, countryCode),
          href: getBrowseMonthPageHref({
            countryCode,
            locale,
            content,
            monthLabel: label,
          }),
          count,
        }))
        .sort((a, b) => compareBrowseMonthKeys(a.key, b.key)),
      cities: visibleCities,
      neighboring,
      regionCityOverlaps,
      crossLocaleCityRedirects,
    };
  })();

  browseOverviewDataCache.set(cacheKey, pending);
  return pending;
}

export async function listRegionCityOverlapRedirectsForLocale(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<Array<{ source: string; destination: string; permanent: true }>> {
  const overview = await getBrowseOverviewData(args);
  return [
    ...listRegionCityOverlapRedirects(overview.regionCityOverlaps),
    ...overview.crossLocaleCityRedirects,
  ];
}

export async function getBrowseCityRows(
  countryCode: string,
  cityLabel: string | readonly string[],
): Promise<RaceListRow[]> {
  const requested = (Array.isArray(cityLabel) ? cityLabel : [cityLabel])
    .map((value) => value.trim())
    .filter(Boolean);
  const aliases = Array.from(
    new Set(requested.flatMap((label) => qualifiedCityAliases(countryCode, label))),
  );
  const cacheKey = `${countryCode}:${aliases.map((alias) => alias.toLocaleLowerCase()).sort().join('|')}`;
  const cached = browseCityRowsCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const allRows = await getAllRaceListRows(countryCode);
    return filterRowsToUpcomingWindow(allRows.rows).filter(
      (row) => isDomesticOrigin(row.origin_country, countryCode) && rowMatchesAnyCity(row, aliases),
    );
  })();

  browseCityRowsCache.set(cacheKey, pending);
  return pending;
}

function scopedRaceTypeEntriesFromRows(args: {
  rows: RaceListRow[];
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  scopeKind: 'county' | 'month' | 'city';
  scopeLabel: string;
  scopeHref: string;
  isQualifiedCity?: boolean;
}): BrowseScopedRaceTypeEntry[] {
  const policy = getBrowseSeoIndexingPolicy(args.content);
  const typeOptions = (args.content.type_options as Record<string, string> | undefined) ?? {};
  const comboKind =
    args.scopeKind === 'county'
      ? 'race_type_county'
      : args.scopeKind === 'month'
        ? 'race_type_month'
        : 'race_type_city';
  const typeCounts = new Map<string, number>();
  for (const row of args.rows) {
    const key = row.race_type?.trim().toLowerCase();
    if (!key) continue;
    addEntryCount(typeCounts, key);
  }

  return [...typeCounts.entries()]
    .filter(([key, count]) =>
      isBrowseCombinationAllowed(policy, comboKind, {
        raceTypeKey: key,
        count,
        isQualifiedCity: args.isQualifiedCity,
      }),
    )
    .map(([key, count]) => {
      const slug = raceTypeSlug(args.countryCode, args.locale, args.content, key);
      return {
        key,
        label: typeOptions[key] ?? key,
        slug,
        href: `${args.scopeHref}${slug}/`,
        count,
      } satisfies BrowseScopedRaceTypeEntry;
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, args.locale === 'en' ? 'en' : 'sv'));
}

export function getScopedRaceTypeEntries(args: {
  rows: RaceListRow[];
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  scopeKind: 'county' | 'month' | 'city';
  scopeLabel: string;
  scopeHref: string;
  isQualifiedCity?: boolean;
}): BrowseScopedRaceTypeEntry[] {
  return scopedRaceTypeEntriesFromRows(args);
}

export async function getBrowseNeighboringRows(
  countryCode: string,
  neighborCountryCode: string | null | undefined,
): Promise<RaceListRow[]> {
  const normalized = neighborCountryCode?.trim().toLowerCase() ?? '';
  const cacheKey = `${countryCode}:${normalized}`;
  const cached = browseNeighboringRowsCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const allRows = await getAllRaceListRows(countryCode);
    return filterRowsToUpcomingWindow(allRows.rows).filter((row) => {
      const origin = row.origin_country?.trim().toLowerCase() ?? '';
      if (!origin || isDomesticOrigin(origin, countryCode)) return false;
      if (!normalized) return true;
      return origin === normalized;
    });
  })();

  browseNeighboringRowsCache.set(cacheKey, pending);
  return pending;
}

export async function getCategorySnapshot(args: {
  countryCode: string;
  category: BrowseCategoryEntry;
}) {
  const { countryCode, category } = args;
  const allRows = await getAllRaceListRows(countryCode);
  const rows = filterRowsToUpcomingWindow(
    allRows.rows.filter(
      (row) =>
        isDomesticOrigin(row.origin_country, countryCode) && matchesCategory(row, category.option),
    ),
  );
  return {
    rows,
    total: rows.length,
    source: allRows.source,
  };
}

export function getCategoryFilters(category: BrowseCategoryEntry): RaceListSnapshotFilters {
  return categoryFiltersForOption(category.option);
}

/**
 * 308 sources for category slugs that collapse onto another label. Includes the
 * category hub and each race-type combination the survivor actually generates.
 * Empty when this locale's YAML has one label per distance.
 */
async function listEnglishBackyardCategoryRedirects(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<Array<{ source: string; destination: string }>> {
  const { countryCode, locale, content } = args;
  if (locale !== 'en') return [];
  const verbose = content.verbose_local_distance_mapping as Record<string, unknown> | undefined;
  const backyardCategory = englishBackyardRaceTypeCategoryOption(content.category_mapping, verbose);
  if (!backyardCategory) return [];

  const overview = await getBrowseOverviewData({ countryCode, locale, content });
  const survivor = overview.types.find((entry) => entry.key === 'backyard');
  if (!survivor?.href) return [];

  const retiredSlug = slugify(backyardCategory.label, countryCode);
  const survivorHref = survivor.href.endsWith('/') ? survivor.href : `${survivor.href}/`;
  const survivorBase = survivorHref.replace(/\/$/, '');
  const sources = [
    categoryPagePath(countryCode, locale, content, retiredSlug),
    `${survivorBase}/${retiredSlug}/`,
  ];
  return sources.map((source) => ({ source, destination: survivorHref }));
}

function stripRedirectPath(pathValue: string): string {
  const normalized = String(pathValue ?? '').trim();
  if (normalized.length > 1 && normalized.endsWith('/')) return normalized.slice(0, -1);
  return normalized;
}

function withRedirectTrailingSlash(pathValue: string): string {
  const base = stripRedirectPath(pathValue);
  return base.endsWith('/') ? base : `${base}/`;
}

/** Exact, slash, and :path* sources pointing at a fixed URL or preserving the suffix. */
export function redirectPathVariants(
  sourceHref: string,
  destinationHref: string,
  options: { preserveSubpath?: boolean } = {},
): Array<{ source: string; destination: string }> {
  const sourceBase = stripRedirectPath(sourceHref);
  const destination = withRedirectTrailingSlash(destinationHref);
  const destinationWithPath = `${stripRedirectPath(destination)}/:path*`;
  const preserve = options.preserveSubpath ?? false;
  return [
    { source: sourceBase, destination },
    { source: `${sourceBase}/`, destination },
    {
      source: `${sourceBase}/:path*`,
      destination: preserve ? destinationWithPath : destination,
    },
  ];
}

/**
 * English category hubs removed because native has no twin (for example 50 miles on AT/CH/DE/PL/RO).
 * 308 to the all-regions calendar or the matching race-type hub so legacy URLs do not 404.
 */
export async function listEnglishUnpairedCategoryRedirects(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<Array<{ source: string; destination: string }>> {
  const { countryCode, locale, content } = args;
  if (locale !== 'en' || !hasEnglishMerge(countryCode)) return [];

  const raw = await getBrowseCategoryEntriesRaw(args);
  const paired = await getBrowseCategoryEntries(args);
  const pairedIds = new Set(paired.map((entry) => categoryIdentity(entry.option)));
  const typeOptions = (content.type_options as Record<string, string> | undefined) ?? {};
  const allRegionsHref = `${raceListBasePath(countryCode, locale, content)}${allCountiesSlug(countryCode, content)}/`;

  const redirects: Array<{ source: string; destination: string }> = [];
  for (const entry of raw) {
    if (pairedIds.has(categoryIdentity(entry.option))) continue;
    for (const variant of redirectPathVariants(entry.href, allRegionsHref)) {
      redirects.push(variant);
    }
    for (const typeLink of entry.allTypes) {
      const raceTypeKey = Object.entries(typeOptions).find(([, label]) => label === typeLink.label)?.[0];
      if (!raceTypeKey) continue;
      const destination = getBrowseTypePageHref({
        countryCode,
        locale,
        content,
        raceTypeKey,
      });
      for (const variant of redirectPathVariants(typeLink.href, destination)) {
        redirects.push(variant);
      }
    }
  }
  return redirects;
}

/** When English distance slugs used localized YAML labels, 308 to stable English keys (half-marathon). */
export async function listEnglishDistanceSlugLegacyRedirects(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<Array<{ source: string; destination: string }>> {
  const { countryCode, locale, content } = args;
  if (locale !== 'en') return [];
  const verbose = content.verbose_local_distance_mapping as Record<string, unknown> | undefined;
  const options = categoryFilterOptionsFromYaml(content.category_mapping, verbose).filter(
    (option) => option.kind === 'distance' && !isCollapsedEnglishBackyardRaceTypeCategory(locale, option),
  );
  const categories = await getBrowseCategoryEntries(args);
  const redirects: Array<{ source: string; destination: string }> = [];
  for (const option of options) {
    const oldSlug = slugify(option.label, countryCode);
    const newSlug = categorySlugForLocale(countryCode, locale, option);
    if (!oldSlug || !newSlug || oldSlug === newSlug) continue;
    const survivorEntry = categories.find((entry) => entry.slug === newSlug);
    if (!survivorEntry) continue;
    redirects.push({
      source: categoryPagePath(countryCode, locale, content, oldSlug),
      destination: survivorEntry.href,
    });
    for (const typeLink of survivorEntry.allTypes) {
      const destination = typeLink.href.endsWith('/') ? typeLink.href : `${typeLink.href}/`;
      const needle = `/${newSlug}/`;
      if (!destination.includes(needle)) continue;
      redirects.push({
        source: destination.replace(needle, `/${oldSlug}/`),
        destination,
      });
    }
  }
  return redirects;
}

export async function listCategorySynonymRedirects(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): Promise<Array<{ source: string; destination: string }>> {
  const { countryCode, locale, content } = args;
  const verbose = content.verbose_local_distance_mapping as Record<string, unknown> | undefined;
  const retired = categorySynonymRetirements(content.category_mapping, verbose);

  const categories = await getBrowseCategoryEntries(args);
  const redirects: Array<{ source: string; destination: string }> = [];
  for (const { option, survivor } of retired) {
    const fromSlug = categorySlugForLocale(countryCode, locale, option);
    const toSlug = categorySlugForLocale(countryCode, locale, survivor);
    if (!fromSlug || fromSlug === toSlug) continue;
    const survivorEntry = categories.find((entry) => entry.slug === toSlug);
    if (!survivorEntry) continue;

    redirects.push({
      source: categoryPagePath(countryCode, locale, content, fromSlug),
      destination: survivorEntry.href,
    });
    for (const typeLink of survivorEntry.allTypes) {
      const destination = typeLink.href.endsWith('/') ? typeLink.href : `${typeLink.href}/`;
      const needle = `/${toSlug}/`;
      if (!destination.endsWith(needle)) continue;
      redirects.push({
        source: `${destination.slice(0, -needle.length)}/${fromSlug}/`,
        destination,
      });
    }
  }
  redirects.push(...(await listEnglishBackyardCategoryRedirects(args)));
  redirects.push(...(await listEnglishDistanceSlugLegacyRedirects(args)));
  return redirects;
}

export function findMatchingBrowseCategory(
  categories: BrowseCategoryEntry[],
  target: BrowseCategoryEntry,
): BrowseCategoryEntry | undefined {
  const id = categoryIdentity(target.option);
  return categories.find((entry) => categoryIdentity(entry.option) === id);
}

export function getCategoryItemListJson(args: {
  rows: RaceListRow[];
  total: number;
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  racePageFolder: string;
}) {
  const { rows, total, countryCode, locale, content, racePageFolder } = args;
  const translationLocale = translationLocaleForContent(content, locale);
  const baseUrl = (content.base_url ?? '').replace(/\/$/, '');
  const marketRouteTargets = getMarketRouteTargets();

  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: total,
    itemListElement: rows.map((row, index) => {
      const translation = pickTranslation(row.race_translations, translationLocale);
      const href = resolveRaceDetailHref({
        hostCountryCode: countryCode,
        routeLocale: locale,
        localRacePageFolder: racePageFolder,
        row,
        marketRouteTargets,
      });
      const rawDate = firstRaceDate(row);
      const locationName =
        typeof row.payload?.location === 'string' && row.payload.location.trim()
          ? locationForLocale(row.payload.location, locale)
          : typeof row.payload?.nearest_city === 'string' && row.payload.nearest_city.trim()
            ? row.payload.nearest_city.trim()
            : row.county ?? '';
      const typeLocal = translation?.type_local ?? row.race_type ?? '';
      return {
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'SportsEvent',
          identifier: row.domain_name,
          name: translation?.name ?? row.domain_name,
          description:
            translation?.description ??
            (typeof row.payload?.description === 'string' ? row.payload.description : ''),
          url: absoluteUrl(baseUrl, href),
          image: rowPrimaryImage(row) ?? undefined,
          sport: `Running${typeLocal ? `, ${typeLocal}` : ''}`,
          eventStatus: 'https://schema.org/EventScheduled',
          startDate: formatSchemaDate(rawDate) ?? undefined,
          location: {
            '@type': 'Place',
            name: locationName,
            address: {
              '@type': 'PostalAddress',
              addressCountry: String(row.origin_country ?? countryCode).toUpperCase(),
              addressLocality:
                typeof row.payload?.nearest_city === 'string' ? row.payload.nearest_city : undefined,
              addressRegion: row.county ?? undefined,
            },
          },
        },
      };
    }),
  });
}

export function getBrowseNavigationJson(args: {
  entries: BrowseNavigationEntry[];
  content: IndexYaml;
  locale: Locale;
}): string | null {
  const baseUrl = String(args.content.base_url ?? '').replace(/\/$/, '');
  const entries = args.entries.filter((entry) => entry.href && entry.label && entry.count > 0).slice(0, 8);
  if (entries.length === 0) return null;

  const raceLabel = args.locale === 'en' ? 'races' : 'lopp';
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: entries.length,
    itemListElement: entries.map((entry) => ({
      '@type': 'SiteNavigationElement',
      name: entry.label,
      numberOfItems: entry.count,
      description:
        args.locale === 'en'
          ? `View ${entry.count} ${entry.label} ${raceLabel}`
          : `Visa ${entry.count} ${entry.label} ${raceLabel}`,
      url: absoluteUrl(baseUrl, entry.href),
    })),
  });
}

function sortNavigationEntries(entries: BrowseNavigationEntry[]): BrowseNavigationEntry[] {
  const deduped = new Map<string, BrowseNavigationEntry>();
  for (const entry of entries) {
    if (!entry.href || !entry.label || entry.count <= 0) continue;
    const key = entry.href;
    const existing = deduped.get(key);
    if (!existing || entry.count > existing.count) {
      deduped.set(key, entry);
    }
  }

  return [...deduped.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv'));
}

export function getOverviewPopularNavigationEntries(args: {
  overviewData: BrowseOverviewData;
}): BrowseNavigationEntry[] {
  return sortNavigationEntries([
    ...args.overviewData.categories.map((entry) => ({
      label: entry.label,
      href: entry.href,
      count: entry.count,
    })),
    ...args.overviewData.types.map((entry) => ({
      label: entry.label,
      href: entry.href,
      count: entry.count,
    })),
  ]).slice(0, 5);
}

export function getCategorySiblingNavigationEntries(args: {
  category: BrowseCategoryEntry;
  currentRaceTypeKey?: string;
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
}): BrowseNavigationEntry[] {
  return args.category.allTypes
    .filter((entry) => !args.currentRaceTypeKey || slugify(args.currentRaceTypeKey, args.countryCode) !== slugify(entry.href.split('/').filter(Boolean).pop() ?? '', args.countryCode))
    .map((entry) => ({
      label: entry.label,
      href: entry.href,
      count: entry.count,
    }));
}

export function getTypeCategoryNavigationEntries(args: {
  rows: RaceListRow[];
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  raceTypeKey: string;
}): BrowseNavigationEntry[] {
  const policy = getBrowseSeoIndexingPolicy(args.content);
  const options = categoryFilterOptionsFromYaml(
    args.content.category_mapping,
    args.content.verbose_local_distance_mapping as Record<string, unknown> | undefined,
  );
  return options
    .map((option) => {
      const count = args.rows.filter((row) => matchesCategory(row, option)).length;
      if (count === 0) return null;
      if (
        !isBrowseCombinationAllowed(policy, 'race_type_category', {
          raceTypeKey: args.raceTypeKey,
          categoryKey: option.key,
          label: option.label,
          count,
        })
      ) {
        return null;
      }
      const categorySlug = categorySlugForLocale(args.countryCode, args.locale, option);
      return {
        label: option.label,
        count,
        href: getCategoryTypePageHref({
          countryCode: args.countryCode,
          locale: args.locale,
          content: args.content,
          categorySlug,
          raceTypeKey: args.raceTypeKey,
        }),
      } satisfies BrowseNavigationEntry;
    })
    .filter((entry): entry is BrowseNavigationEntry => entry !== null)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'sv'))
    .slice(0, 5);
}

export function getScopedPopularNavigationEntries(args: {
  rows: RaceListRow[];
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  currentHref: string;
  lockedRaceTypeKey?: string;
  lockedCategoryLabel?: string;
}): BrowseNavigationEntry[] {
  const policy = getBrowseSeoIndexingPolicy(args.content);
  const options = categoryFilterOptionsFromYaml(
    args.content.category_mapping,
    args.content.verbose_local_distance_mapping as Record<string, unknown> | undefined,
  );
  const typeOptions = (args.content.type_options as Record<string, string> | undefined) ?? {};
  const lockedRaceType = args.lockedRaceTypeKey?.trim().toLowerCase() ?? '';
  const lockedCategory = args.lockedCategoryLabel?.trim().toLowerCase() ?? '';

  const categoryEntries = options
    .map((option) => {
      if (lockedCategory && option.label.trim().toLowerCase() === lockedCategory) return null;
      const count = args.rows.filter((row) => matchesCategory(row, option)).length;
      if (count === 0) return null;
      if (
        !isBrowseStandaloneAllowed(policy, 'category', {
          categoryKey: option.key,
          label: option.label,
          count,
        })
      ) {
        return null;
      }
      return {
        label: option.label,
        href: withQueryParams(args.currentHref, { category: option.label }),
        count,
      } satisfies BrowseNavigationEntry;
    })
    .filter((entry): entry is BrowseNavigationEntry => entry !== null);

  const typeCounts = new Map<string, number>();
  for (const row of args.rows) {
    const key = row.race_type?.trim().toLowerCase();
    if (!key) continue;
    addEntryCount(typeCounts, key);
  }

  const typeEntries = [...typeCounts.entries()]
    .filter(([key, count]) =>
      isBrowseStandaloneAllowed(policy, 'race_type', {
        raceTypeKey: key,
        count,
      }),
    )
    .map(([key, count]) => ({
      label: typeOptions[key] ?? key,
      href:
        key === lockedRaceType
          ? ''
          : withQueryParams(args.currentHref, { raceType: key }),
      count,
    }));

  return sortNavigationEntries([...categoryEntries, ...typeEntries]).slice(0, 5);
}

export function getCategoryTranslationLocale(content: IndexYaml, locale: Locale): string {
  return translationLocaleForContent(content, locale);
}
