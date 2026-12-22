/**
 * County and city calendars that share the same URL slug (e.g. Berlin, Oslo, Stockholm).
 * The city calendar 308s to the county calendar; the city page is not built or linked.
 */

import type { BrowseOverviewSectionEntry } from './raceBrowse';

export type RegionCitySlugOverlap = {
  county: BrowseOverviewSectionEntry;
  city: BrowseOverviewSectionEntry;
};

function foldRegionCityKey(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
}

/** Pairs where the county calendar slug equals the qualified city calendar slug. */
export function findRegionCitySlugOverlaps(args: {
  counties: BrowseOverviewSectionEntry[];
  cities: BrowseOverviewSectionEntry[];
  /** Qualified-city `county` field keyed by folded city label → folded county key. */
  cityToCountyKeys?: Map<string, string>;
}): RegionCitySlugOverlap[] {
  const cityBySlug = new Map(args.cities.map((city) => [city.slug, city]));
  const countyByKey = new Map(args.counties.map((county) => [foldRegionCityKey(county.key), county]));
  const overlaps: RegionCitySlugOverlap[] = [];
  const pairedCitySlugs = new Set<string>();

  const addPair = (county: BrowseOverviewSectionEntry, city: BrowseOverviewSectionEntry) => {
    if (pairedCitySlugs.has(city.slug)) return;
    pairedCitySlugs.add(city.slug);
    overlaps.push({ county, city });
  };

  for (const county of args.counties) {
    const city = cityBySlug.get(county.slug);
    if (city) addPair(county, city);
  }

  const cityToCountyKeys = args.cityToCountyKeys ?? new Map();
  for (const city of args.cities) {
    if (pairedCitySlugs.has(city.slug)) continue;
    const countyKey = cityToCountyKeys.get(foldRegionCityKey(city.key));
    if (!countyKey) continue;
    const county = countyByKey.get(countyKey);
    if (county) addPair(county, city);
  }

  return overlaps;
}

export function mergedRegionCitySlugs(overlaps: RegionCitySlugOverlap[]): Set<string> {
  return new Set(overlaps.map((pair) => pair.city.slug));
}

function stripTrailingSlash(path: string): string {
  const normalized = String(path ?? '').trim();
  if (normalized.length > 1 && normalized.endsWith('/')) return normalized.slice(0, -1);
  return normalized;
}

function withTrailingSlash(path: string): string {
  const base = stripTrailingSlash(path);
  return base.endsWith('/') ? base : `${base}/`;
}

/**
 * Vercel redirect rows: city scope → county scope, with and without trailing slashes and :path*.
 */
export function regionCityOverlapRedirectRows(args: {
  cityHref: string;
  countyHref: string;
  market?: string;
}): Array<{ source: string; destination: string; permanent: true; market?: string }> {
  const destination = withTrailingSlash(args.countyHref);
  const sourceBase = stripTrailingSlash(args.cityHref);
  const market = args.market?.trim().toLowerCase();
  const tag = market ? { market } : {};
  return [
    { source: sourceBase, destination, permanent: true, ...tag },
    { source: `${sourceBase}/`, destination, permanent: true, ...tag },
    {
      source: `${sourceBase}/:path*`,
      destination,
      permanent: true,
      ...tag,
    },
  ];
}

export function listRegionCityOverlapRedirects(
  overlaps: RegionCitySlugOverlap[],
  market?: string,
): Array<{ source: string; destination: string; permanent: true; market?: string }> {
  const redirects: Array<{ source: string; destination: string; permanent: true; market?: string }> = [];
  for (const { county, city } of overlaps) {
    redirects.push(
      ...regionCityOverlapRedirectRows({
        cityHref: city.href,
        countyHref: county.href,
        market,
      }),
    );
  }
  return redirects;
}