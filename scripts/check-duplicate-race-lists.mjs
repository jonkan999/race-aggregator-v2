#!/usr/bin/env node
/**
 * Fail the build when two indexable calendar pages in one locale list nearly
 * the same races. Similarity is Jaccard on race slugs (domain_name).
 * A pair is allowed when one page canonicalises or 308-redirects to the other,
 * or when it is listed in config/duplicate-race-list-allowlist.json.
 *
 * Also fails when a collapsed category synonym is still a generated URL without
 * a 308 in config/redirects/.
 *
 * Import with node --experimental-strip-types --import ./tests/register-ts-resolver.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveMarketCode } from './lib/market-config.mjs';
import {
  DUPLICATE_RACE_LIST_THRESHOLD,
  findDuplicateRaceLists,
  normalizeCalendarPath,
  redirectDestinationMap,
} from './lib/duplicate-race-lists.mjs';
import { filterConfigsForMarket, loadRedirectConfigs } from './merge-vercel-redirects.mjs';
import { hasEnglishMerge, loadIndexYaml } from '../src/lib/content.ts';
import { RACE_LIST_PAGE_SIZE } from '../src/lib/raceListConfig.ts';
import { defaultUpcomingRaceListFilters, getRaceListSnapshot } from '../src/lib/raceListSsg.ts';
import {
  getIndexableBrowseCategoryEntries,
  getBrowseCityRows,
  getBrowseOverviewData,
  raceTypeSlug,
  getBrowseNeighboringRows,
  getCategorySnapshot,
  getLocalNeighboringRaceEntries,
  getRaceListBaseHref,
  getScopedRaceTypeEntries,
  listCategorySynonymRedirects,
  listRegionCityOverlapRedirectsForLocale,
  qualifiedCityAliases,
} from '../src/lib/raceBrowse.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FULL_PAGE = 100000;

function raceKeys(rows) {
  const keys = [];
  for (const row of rows ?? []) {
    const key = typeof row?.domain_name === 'string' && row.domain_name ? row.domain_name : row?.id;
    if (typeof key === 'string' && key) keys.push(key);
  }
  return keys;
}

async function snapshotKeys(countryCode, filters) {
  const snapshot = await getRaceListSnapshot(countryCode, filters, 1, FULL_PAGE);
  return raceKeys(snapshot.rows);
}

function addPage(pages, seen, page) {
  const pathName = normalizeCalendarPath(page.path);
  if (!pathName || seen.has(`${page.locale}\u0000${pathName}`)) return;
  seen.add(`${page.locale}\u0000${pathName}`);
  pages.push({ ...page, path: pathName });
}

export async function collectIndexableCalendarPages(countryCode) {
  const pages = [];
  const seen = new Set();
  const locales = hasEnglishMerge(countryCode) ? ['native', 'en'] : ['native'];

  for (const locale of locales) {
    const content = loadIndexYaml(countryCode, locale);
    const upcoming = defaultUpcomingRaceListFilters();
    addPage(pages, seen, {
      locale,
      path: getRaceListBaseHref(countryCode, locale, content),
      raceIds: await snapshotKeys(countryCode, upcoming),
      scopeKind: 'root',
    });

    const overview = await getBrowseOverviewData({ countryCode, locale, content });

    for (const county of overview.counties) {
      const filters = { ...upcoming, county: county.key };
      addPage(pages, seen, {
        locale,
        path: county.href,
        raceIds: await snapshotKeys(countryCode, filters),
        scopeKind: 'county',
      });
      const page1 = await getRaceListSnapshot(countryCode, filters, 1, RACE_LIST_PAGE_SIZE);
      const typeEntries = getScopedRaceTypeEntries({
        rows: page1.rows,
        countryCode,
        locale,
        content,
        scopeKind: 'county',
        scopeLabel: county.label,
        scopeHref: county.href,
      });
      for (const typeEntry of typeEntries) {
        addPage(pages, seen, {
          locale,
          path: typeEntry.href,
          raceIds: await snapshotKeys(countryCode, { ...filters, raceType: typeEntry.key }),
        });
      }
    }

    for (const month of overview.months) {
      const filters = { ...upcoming, month: Number.parseInt(month.key, 10) };
      addPage(pages, seen, {
        locale,
        path: month.href,
        raceIds: await snapshotKeys(countryCode, filters),
      });
      const page1 = await getRaceListSnapshot(countryCode, filters, 1, RACE_LIST_PAGE_SIZE);
      const typeEntries = getScopedRaceTypeEntries({
        rows: page1.rows,
        countryCode,
        locale,
        content,
        scopeKind: 'month',
        scopeLabel: month.label,
        scopeHref: month.href,
      });
      for (const typeEntry of typeEntries) {
        addPage(pages, seen, {
          locale,
          path: typeEntry.href,
          raceIds: await snapshotKeys(countryCode, { ...filters, raceType: typeEntry.key }),
        });
      }
    }

    for (const city of overview.cities) {
      const rows = await getBrowseCityRows(countryCode, qualifiedCityAliases(countryCode, city.key));
      addPage(pages, seen, {
        locale,
        path: city.href,
        raceIds: raceKeys(rows),
        scopeKind: 'city',
      });
    }

    for (const typeEntry of overview.types) {
      addPage(pages, seen, {
        locale,
        path: typeEntry.href,
        raceIds: await snapshotKeys(countryCode, { ...upcoming, raceType: typeEntry.key }),
      });
    }

    const typeOptions = content.type_options ?? {};
    const typeSlugToKey = new Map();
    for (const key of Object.keys(typeOptions)) {
      const typeSlug = raceTypeSlug(countryCode, locale, content, key);
      typeSlugToKey.set(typeSlug, key.trim().toLowerCase());
    }

    const categories = await getIndexableBrowseCategoryEntries({ countryCode, locale, content });
    for (const category of categories) {
      const snapshot = await getCategorySnapshot({ countryCode, category });
      addPage(pages, seen, { locale, path: category.href, raceIds: raceKeys(snapshot.rows) });
      for (const typeLink of category.allTypes) {
        const typeSlug = typeLink.href.split('/').filter(Boolean).at(-2) ?? '';
        const raceTypeKey = typeSlugToKey.get(typeSlug) ?? '';
        const typedRows = snapshot.rows.filter(
          (row) => (row.race_type?.trim().toLowerCase() ?? '') === raceTypeKey,
        );
        addPage(pages, seen, { locale, path: typeLink.href, raceIds: raceKeys(typedRows) });
      }
    }

    const neighbors = await getLocalNeighboringRaceEntries({ countryCode, locale, content });
    for (const neighbor of neighbors) {
      const rows = await getBrowseNeighboringRows(countryCode, neighbor.key);
      addPage(pages, seen, { locale, path: neighbor.href, raceIds: raceKeys(rows) });
    }
  }

  return pages;
}

function loadAllowlist(market) {
  const filePath = path.join(repoRoot, 'config', 'duplicate-race-list-allowlist.json');
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return (Array.isArray(parsed.pairs) ? parsed.pairs : []).filter((pair) => {
    const pairMarket = String(pair.market ?? '').trim().toLowerCase();
    return !pairMarket || pairMarket === market;
  });
}

export async function missingRegionCityOverlapRedirects(countryCode) {
  const locales = hasEnglishMerge(countryCode) ? ['native', 'en'] : ['native'];
  const expected = [];
  for (const locale of locales) {
    const content = loadIndexYaml(countryCode, locale);
    const redirects = await listRegionCityOverlapRedirectsForLocale({ countryCode, locale, content });
    for (const redirect of redirects) {
      expected.push({ locale, ...redirect });
    }
  }
  const redirectTo = redirectDestinationMap(
    filterConfigsForMarket(loadRedirectConfigs(path.join(repoRoot, 'config', 'redirects')), countryCode).flatMap(
      (config) => config.redirects,
    ),
  );
  return expected.filter((redirect) => {
    if (String(redirect.source).includes(':path*')) return false;
    const source = normalizeCalendarPath(redirect.source);
    const destination = normalizeCalendarPath(redirect.destination);
    return redirectTo.get(source) !== destination;
  });
}

export async function missingCategorySynonymRedirects(countryCode) {
  const locales = hasEnglishMerge(countryCode) ? ['native', 'en'] : ['native'];
  const expected = [];
  for (const locale of locales) {
    const content = loadIndexYaml(countryCode, locale);
    const redirects = await listCategorySynonymRedirects({ countryCode, locale, content });
    for (const redirect of redirects) {
      expected.push({ locale, ...redirect });
    }
  }
  const redirectTo = redirectDestinationMap(
    filterConfigsForMarket(loadRedirectConfigs(path.join(repoRoot, 'config', 'redirects')), countryCode).flatMap(
      (config) => config.redirects,
    ),
  );
  return expected.filter((redirect) => {
    const source = normalizeCalendarPath(redirect.source);
    const destination = normalizeCalendarPath(redirect.destination);
    return redirectTo.get(source) !== destination;
  });
}

export function formatDuplicateReport(market, pages, duplicates) {
  const byLocale = new Map();
  for (const page of pages) {
    byLocale.set(page.locale, (byLocale.get(page.locale) ?? 0) + 1);
  }
  const localeSummary = [...byLocale.entries()].map(([locale, count]) => `${locale} ${count}`).join(', ');
  const lines = [
    `duplicate race lists (${market}): ${pages.length} indexable calendar page(s) [${localeSummary}], threshold ${DUPLICATE_RACE_LIST_THRESHOLD}`,
  ];
  if (duplicates.length === 0) {
    lines.push('  no same-locale pair at or above the threshold');
    return lines.join('\n');
  }
  lines.push(`  ${duplicates.length} pair(s) at or above the threshold:`);
  for (const pair of duplicates) {
    lines.push(
      `  ${pair.similarity.toFixed(3)}  ${pair.locale}  ${pair.left} (${pair.leftCount})  ${pair.right} (${pair.rightCount})`,
    );
  }
  return lines.join('\n');
}

async function main() {
  const market = getActiveMarketCode();
  const pages = await collectIndexableCalendarPages(market);
  const duplicates = findDuplicateRaceLists(pages, {
    allowlist: loadAllowlist(market),
    redirectTo: redirectDestinationMap(
      filterConfigsForMarket(loadRedirectConfigs(path.join(repoRoot, 'config', 'redirects')), market).flatMap(
        (config) => config.redirects,
      ),
    ),
  });
  console.log(formatDuplicateReport(market, pages, duplicates));

  const missingRegionCity = await missingRegionCityOverlapRedirects(market);
  if (missingRegionCity.length === 0) {
    console.log(`region-city overlap redirects (${market}): covered`);
  } else {
    console.error(`region-city overlap redirects (${market}): ${missingRegionCity.length} missing 308(s):`);
    for (const redirect of missingRegionCity) {
      console.error(`  ${redirect.locale}  ${redirect.source}  ->  ${redirect.destination}`);
    }
  }

  const missingRedirects = await missingCategorySynonymRedirects(market);
  if (missingRedirects.length === 0) {
    console.log(`category synonym redirects (${market}): covered`);
  } else {
    console.error(`category synonym redirects (${market}): ${missingRedirects.length} missing 308(s):`);
    for (const redirect of missingRedirects) {
      console.error(`  ${redirect.locale}  ${redirect.source}  ->  ${redirect.destination}`);
    }
  }

  if (duplicates.length > 0 || missingRedirects.length > 0 || missingRegionCity.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
