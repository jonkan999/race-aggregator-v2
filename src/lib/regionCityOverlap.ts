/**
 * County and city calendars that share the same URL slug (e.g. Berlin, Oslo, Stockholm).
 * The city calendar 308s to the county calendar; the city page is not built or linked.
 */

import type { BrowseOverviewSectionEntry } from './raceBrowse';

export type RegionCitySlugOverlap = {
  county: BrowseOverviewSectionEntry;
  city: BrowseOverviewSectionEntry;
};

/** Pairs where the county calendar slug equals the qualified city calendar slug. */
export function findRegionCitySlugOverlaps(args: {
  counties: BrowseOverviewSectionEntry[];
  cities: BrowseOverviewSectionEntry[];
}): RegionCitySlugOverlap[] {
  const cityBySlug = new Map(args.cities.map((city) => [city.slug, city]));
  const overlaps: RegionCitySlugOverlap[] = [];
  for (const county of args.counties) {
    const city = cityBySlug.get(county.slug);
    if (city) overlaps.push({ county, city });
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
  const destinationWithPath = `${stripTrailingSlash(destination)}/:path*`;
  return [
    { source: sourceBase, destination, permanent: true, ...tag },
    { source: `${sourceBase}/`, destination, permanent: true, ...tag },
    {
      source: `${sourceBase}/:path*`,
      destination: destinationWithPath,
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