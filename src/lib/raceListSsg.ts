/**
 * Build-time snapshot for race list page 1 (no filters).
 * Prefer Supabase when server env has URL + secret; otherwise read repo JSON (CI/dev without DB).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { nativeTranslationLocale } from './content';
import { resolveMarketDataRoot } from './market';
import { RACE_LIST_PAGE_SIZE } from './raceListConfig';
import {
  normalizeNeighborCountryCodes,
  parseNeighboringSelection,
  rowMatchesNeighborAndCountyFilter,
} from './neighboringSelection';
import type { RaceListRow, RaceTranslationRow } from './raceListRow';
import { compareRaceRowsByRelevantDate } from './upcomingRaceWindow';
import { resolveRaceDistanceMeters, rowMatchesDistanceRange } from './raceDistances.js';

export type SsgRaceRow = RaceListRow;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const countriesRoot = resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
const allRowsCache = new Map<string, Promise<{ rows: SsgRaceRow[]; source: RaceListSsgSource }>>();
const snapshotCache = new Map<
  string,
  Promise<{
    rows: SsgRaceRow[];
    total: number;
    source: RaceListSsgSource;
  }>
>();

const legacyListSelect =
  'id, domain_name, county, race_type, origin_country, race_dates, latitude, longitude, distance_m, website, payload, updated_at, race_translations ( locale, name, type_local, distance_verbose, description )';

const listSelect =
  'id, domain_name, county, race_type, origin_country, race_dates, latitude, longitude, distance_m, website, payload, updated_at, race_translations ( locale, name, type_local, distance_verbose, description, additional, course_highlights )';

export type RaceListSnapshotFilters = {
  county?: string | null;
  raceType?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  month?: number | null;
  distanceMinKm?: number | null;
  distanceMaxKm?: number | null;
  originCountry?: string | null;
  includeNeighboring?: boolean | null;
  neighborCountries?: string[] | null;
};

export function todayYyyyMmDdForSsg(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function oneYearFromTodayYyyyMmDdForSsg(now = new Date()): string {
  const next = new Date(now);
  next.setFullYear(next.getFullYear() + 1);
  const year = next.getFullYear();
  const month = String(next.getMonth() + 1).padStart(2, '0');
  const day = String(next.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function defaultUpcomingRaceListFilters(now = new Date()): RaceListSnapshotFilters {
  return {
    dateFrom: todayYyyyMmDdForSsg(now),
    dateTo: oneYearFromTodayYyyyMmDdForSsg(now),
  };
}

function compareRaceRowsByDateThenDomain(
  a: SsgRaceRow,
  b: SsgRaceRow,
  startComparable?: string | null,
  endComparable?: string | null,
): number {
  return compareRaceRowsByRelevantDate(a, b, startComparable, endComparable);
}

function dataCountryDir(code: string): string {
  return path.join(countriesRoot, code);
}

function buildSnapshotPath(countryCode: string): string | null {
  const dir = process.env.RACE_LIST_BUILD_SNAPSHOT_DIR?.trim();
  if (!dir) return null;
  return path.join(dir, `${countryCode}.json`);
}

function normalizeComparableDate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const digits = raw.replaceAll('-', '').trim();
  return /^\d{8}$/.test(digits) ? digits : null;
}

function parseMonthFromYyyymmdd(raw: string | null): number | null {
  if (!raw || raw.length < 6) return null;
  const month = Number.parseInt(raw.slice(4, 6), 10);
  return Number.isFinite(month) ? month : null;
}

function raceHasMonth(row: SsgRaceRow, month: number | null | undefined): boolean {
  if (!month) return true;
  if (!Array.isArray(row.race_dates)) return false;
  return row.race_dates.some((entry) => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') return false;
    return parseMonthFromYyyymmdd(entry[0]) === month;
  });
}

function raceHasDateInRange(
  row: SsgRaceRow,
  dateFrom: string | null | undefined,
  dateTo: string | null | undefined,
): boolean {
  const from = normalizeComparableDate(dateFrom);
  const to = normalizeComparableDate(dateTo);
  if (!from && !to) return true;
  if (!Array.isArray(row.race_dates)) return false;
  return row.race_dates.some((entry) => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') return false;
    const candidate = normalizeComparableDate(entry[0]);
    if (!candidate) return false;
    if (from && candidate < from) return false;
    if (to && candidate > to) return false;
    return true;
  });
}

function raceHasDistanceInRange(
  row: SsgRaceRow,
  minKm: number | null | undefined,
  maxKm: number | null | undefined,
): boolean {
  if (minKm == null && maxKm == null) return true;
  return rowMatchesDistanceRange(row, minKm ?? null, maxKm ?? null);
}

function applySnapshotFilters(
  rows: SsgRaceRow[],
  countryCode: string,
  filters: RaceListSnapshotFilters,
): SsgRaceRow[] {
  const county = filters.county?.trim() ?? '';
  const raceType = filters.raceType?.trim().toLowerCase() ?? '';
  const originCountry = filters.originCountry?.trim().toLowerCase() ?? '';
  const includeNeighboring = Boolean(filters.includeNeighboring);
  const neighboringSelection = includeNeighboring
    ? { kind: 'all' as const }
    : originCountry
      ? { kind: 'country' as const, code: originCountry }
      : parseNeighboringSelection(county);
  const visibleNeighborCodes = normalizeNeighborCountryCodes(filters.neighborCountries);
  return rows.filter((row) => {
    if (
      !rowMatchesNeighborAndCountyFilter({
        originCountry: row.origin_country,
        county: row.county,
        hostCountryCode: countryCode,
        selectedCounty: neighboringSelection ? '' : county,
        neighboringSelection,
        visibleNeighborCodes,
      })
    ) {
      return false;
    }
    if (raceType) {
      const rowRaceType = row.race_type?.trim().toLowerCase() ?? '';
      if (rowRaceType !== raceType) return false;
    }
    if (!raceHasMonth(row, filters.month)) return false;
    if (!raceHasDateInRange(row, filters.dateFrom, filters.dateTo)) return false;
    if (!raceHasDistanceInRange(row, filters.distanceMinKm, filters.distanceMaxKm)) return false;
    return true;
  });
}

function loadAllRowsFromJson(countryCode: string): SsgRaceRow[] {
  const nativeLocale = nativeTranslationLocale(countryCode);
  const base = dataCountryDir(countryCode);
  const localPath = fs.existsSync(path.join(base, 'final_races_w_neighbors.json'))
    ? path.join(base, 'final_races_w_neighbors.json')
    : path.join(base, 'final_races.json');
  if (!fs.existsSync(localPath)) {
    return [];
  }
  const localRaces = JSON.parse(fs.readFileSync(localPath, 'utf8')) as Record<string, unknown>[];
  const intPath = fs.existsSync(path.join(base, 'final_races_w_neighbors_int.json'))
    ? path.join(base, 'final_races_w_neighbors_int.json')
    : path.join(base, 'final_races_int.json');
  const intRaces: Record<string, unknown>[] = fs.existsSync(intPath)
    ? JSON.parse(fs.readFileSync(intPath, 'utf8'))
    : [];
  const intByDomain = new Map(intRaces.map((r) => [r.domain_name as string, r]));

  const rows: SsgRaceRow[] = localRaces.map((r) => {
    const domain = r.domain_name as string;
    const ir = intByDomain.get(domain) as Record<string, string | null | undefined> | undefined;
    const translations: RaceTranslationRow[] = [
      {
        locale: nativeLocale,
        name: (r.name as string) ?? null,
        type_local: (r.type_local as string) ?? null,
        distance_verbose: (r.distance_verbose as string) ?? null,
        description: (r.description as string) ?? null,
        additional:
          typeof r.additional === 'string'
            ? r.additional
            : typeof r.additional_info === 'string'
              ? r.additional_info
              : null,
        course_highlights: Array.isArray(r.course_highlights)
          ? r.course_highlights.filter((entry): entry is string => typeof entry === 'string')
          : null,
      },
    ];
    if (ir) {
      translations.push({
        locale: 'en',
        name: ir.name ?? null,
        type_local: ir.type_local ?? null,
        distance_verbose: ir.distance_verbose ?? null,
        description: ir.description ?? null,
        additional:
          typeof ir.additional === 'string'
            ? ir.additional
            : typeof ir.additional_info === 'string'
              ? ir.additional_info
              : null,
        course_highlights: Array.isArray(ir.course_highlights)
          ? ir.course_highlights.filter((entry): entry is string => typeof entry === 'string')
          : null,
      });
    }
    const id = String((r.consolidated_ids as string[])?.[0] ?? domain);
    return {
      id,
      domain_name: domain,
      county: (r.county as string) ?? null,
      race_type: (r.type as string) ?? null,
      origin_country: (r.origin_country as string) ?? countryCode,
      race_dates: r.race_dates ?? [],
      latitude: (r.latitude as number) ?? null,
      longitude: (r.longitude as number) ?? null,
      distance_m: (() => {
        const recorded = Array.isArray(r.distance_m) ? r.distance_m : [];
        if (recorded.length > 0) return recorded;
        const resolved = resolveRaceDistanceMeters(r);
        return resolved.length > 0 ? resolved : recorded;
      })(),
      website: (r.website as string) ?? null,
      payload: r as Record<string, unknown>,
      race_translations: translations,
    };
  });

  rows.sort(compareRaceRowsByDateThenDomain);
  return rows;
}

function hydrateRaceDistances(row: SsgRaceRow): SsgRaceRow {
  const recorded = Array.isArray(row.distance_m) ? row.distance_m : [];
  if (recorded.length > 0) return row;
  const resolved = resolveRaceDistanceMeters(row);
  if (resolved.length === 0) return row;
  return { ...row, distance_m: resolved };
}

function hydrateRaceDistanceRows(rows: SsgRaceRow[]): SsgRaceRow[] {
  return rows.map(hydrateRaceDistances);
}

function loadAllRowsFromBuildSnapshot(countryCode: string): SsgRaceRow[] | null {
  const snapshotPath = buildSnapshotPath(countryCode);
  if (!snapshotPath || !fs.existsSync(snapshotPath)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as {
      rows?: SsgRaceRow[];
    };
    const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
    return [...rows].sort(compareRaceRowsByDateThenDomain);
  } catch {
    return null;
  }
}

function missingTranslationDetailColumns(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? error.code : null;
  const message = 'message' in error ? String(error.message) : '';
  return code === '42703' || message.includes('race_translations_1.additional does not exist');
}

function mergeTranslationDetailFields(
  primaryRows: SsgRaceRow[],
  fallbackRows: SsgRaceRow[],
): SsgRaceRow[] {
  const fallbackByDomain = new Map(fallbackRows.map((row) => [row.domain_name, row]));

  return primaryRows.map((row) => {
    const fallbackRow = fallbackByDomain.get(row.domain_name);
    if (!fallbackRow) return row;

    const translations = row.race_translations ?? [];
    const fallbackTranslations = fallbackRow.race_translations ?? [];
    const fallbackByLocale = new Map(fallbackTranslations.map((entry) => [entry.locale, entry]));
    const mergedTranslations = translations.map((entry) => {
      const fallback = fallbackByLocale.get(entry.locale);
      if (!fallback) return entry;

      const currentHighlights = Array.isArray(entry.course_highlights) ? entry.course_highlights : [];
      const fallbackHighlights = Array.isArray(fallback.course_highlights)
        ? fallback.course_highlights
        : null;

      return {
        ...entry,
        additional:
          typeof entry.additional === 'string' && entry.additional.trim().length > 0
            ? entry.additional
            : fallback.additional ?? null,
        course_highlights:
          currentHighlights.length > 0 ? currentHighlights : fallbackHighlights,
      };
    });

    for (const fallback of fallbackTranslations) {
      if (mergedTranslations.some((entry) => entry.locale === fallback.locale)) continue;
      mergedTranslations.push(fallback);
    }

    return {
      ...row,
      race_translations: mergedTranslations,
    };
  });
}

function isMissingRelation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: string }).code ?? '') : '';
  const message = 'message' in error ? String((error as { message?: string }).message ?? '') : '';
  return code === '42P01' || message.includes('races_for_pages');
}

// PostgREST caps a single response (max-rows) and the large markets hit the
// statement timeout on one unbounded select, so page through by id.
async function fetchPublishedRacesPaged(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any,
  countryCode: string,
  select: string,
  table = 'races_for_pages',
): Promise<{ data: unknown[] | null; error: unknown }> {
  const rows: unknown[] = [];
  let pageSize = 400;
  let offset = 0;
  while (offset < 20000) {
    const { data, error } = await sb
      .from(table)
      .select(select)
      .eq('country_code', countryCode)
      .eq('published', true)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) {
      if ((error as { code?: string }).code === '57014' && pageSize > 25) {
        pageSize = Math.floor(pageSize / 2);
        continue;
      }
      return { data: null, error };
    }
    const batch = (data ?? []) as unknown[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += batch.length;
  }
  return { data: rows, error: null };
}

async function loadAllRowsFromSupabase(countryCode: string): Promise<SsgRaceRow[] | null> {
  const url = process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL;
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url?.trim() || !secret?.trim()) return null;

  try {
    const sb = createClient(url, secret);
    let { data, error: dataErr } = await fetchPublishedRacesPaged(sb, countryCode, listSelect);
    if (dataErr && isMissingRelation(dataErr)) {
      ({ data, error: dataErr } = await fetchPublishedRacesPaged(sb, countryCode, listSelect, 'races'));
    }
    if (dataErr && missingTranslationDetailColumns(dataErr)) {
      ({ data, error: dataErr } = await fetchPublishedRacesPaged(sb, countryCode, legacyListSelect, 'races'));
    }
    if (dataErr || !data) return null;
    return [...(data as unknown as SsgRaceRow[])].sort(compareRaceRowsByDateThenDomain);
  } catch {
    return null;
  }
}

export type RaceListSsgSource = 'supabase' | 'json' | 'empty';

export async function getAllRaceListRows(countryCode: string): Promise<{
  rows: SsgRaceRow[];
  source: RaceListSsgSource;
}> {
  const cacheKey = countryCode;
  const cached = allRowsCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const fromSnapshot = loadAllRowsFromBuildSnapshot(countryCode);
    if (fromSnapshot && fromSnapshot.length > 0) {
      return { rows: hydrateRaceDistanceRows(fromSnapshot), source: 'json' as const };
    }

    const fromJson = loadAllRowsFromJson(countryCode);
    const fromDb = await loadAllRowsFromSupabase(countryCode);
    if (fromDb && fromDb.length > 0) {
      const mergedFromDb = mergeTranslationDetailFields(fromDb, fromJson);
      if (fromJson.length > fromDb.length) {
        return { rows: hydrateRaceDistanceRows(fromJson), source: 'json' as const };
      }
      return { rows: hydrateRaceDistanceRows(mergedFromDb), source: 'supabase' as const };
    }
    if (fromJson.length > 0) {
      return { rows: hydrateRaceDistanceRows(fromJson), source: 'json' as const };
    }
    return { rows: [], source: 'empty' as const };
  })();

  allRowsCache.set(cacheKey, pending);
  return pending;
}

const scopeCache = new Map<
  string,
  Promise<{
    rows: SsgRaceRow[];
    total: number;
    source: RaceListSsgSource;
  }>
>();

/** Every race matching a calendar scope, in list order. Not paged. */
export async function getRaceListScopeRows(
  countryCode: string,
  filters: RaceListSnapshotFilters = {},
): Promise<{
  rows: SsgRaceRow[];
  total: number;
  source: RaceListSsgSource;
}> {
  const cacheKey = JSON.stringify({ countryCode, filters });
  const cached = scopeCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const all = await getAllRaceListRows(countryCode);
    const filtered = applySnapshotFilters(all.rows, countryCode, filters);
    const startComparable = normalizeComparableDate(filters.dateFrom);
    const endComparable = normalizeComparableDate(filters.dateTo);
    filtered.sort((left, right) =>
      compareRaceRowsByDateThenDomain(left, right, startComparable, endComparable),
    );
    return {
      rows: filtered,
      total: filtered.length,
      source: all.source,
    };
  })();

  scopeCache.set(cacheKey, pending);
  return pending;
}

export async function getRaceListSnapshot(
  countryCode: string,
  filters: RaceListSnapshotFilters = {},
  page = 1,
  pageSize = RACE_LIST_PAGE_SIZE,
): Promise<{
  rows: SsgRaceRow[];
  total: number;
  source: RaceListSsgSource;
}> {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);
  const cacheKey = JSON.stringify({
    countryCode,
    filters,
    page: safePage,
    pageSize: safePageSize,
  });
  const cached = snapshotCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    const scope = await getRaceListScopeRows(countryCode, filters);
    const start = (safePage - 1) * safePageSize;
    return {
      rows: scope.rows.slice(start, start + safePageSize),
      total: scope.total,
      source: scope.source,
    };
  })();

  snapshotCache.set(cacheKey, pending);
  return pending;
}

export async function getRaceListFirstPageSnapshot(countryCode: string): Promise<{
  rows: SsgRaceRow[];
  total: number;
  source: RaceListSsgSource;
}> {
  const snapshot = await getRaceListSnapshot(countryCode, defaultUpcomingRaceListFilters());
  if (snapshot.total > 0 || snapshot.rows.length > 0) {
    return snapshot;
  }
  return { rows: [], total: 0, source: 'empty' };
}
