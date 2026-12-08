/**
 * Rows embedded in race-list island props.
 *
 * Googlebot keeps the first 2 MB of uncompressed HTML (including response
 * headers) and ignores the rest. Neighbour and other scoped lists used to put
 * every matching race, with its full payload, into those props. Page 1 stays
 * in the HTML. Larger sets are written to content-hashed JSON and fetched
 * only after the visitor paginates or changes filters.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveRaceDistanceMeters } from './raceDistances.js';
import { LIST_DESCRIPTION_EXCERPT_CHARS } from './raceListRpcContract.js';
import { compareRaceRowsByRelevantDate, nextRaceDateWithinBounds } from './upcomingRaceWindow.ts';

export const RACE_LIST_DATA_URL_PREFIX = '/race-list-data/';

/** Slim JSON kept inline. Above this, the set is a static file. */
export const ISLAND_LOCAL_ROWS_INLINE_MAX_BYTES = 100_000;

export function raceListDatasetDir() {
  const override = process.env.RACE_LIST_DATASET_DIR?.trim();
  if (override) return override;
  return path.join(process.cwd(), '.cache', 'race-list-datasets');
}

function excerptText(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= LIST_DESCRIPTION_EXCERPT_CHARS) return trimmed;
  return trimmed.slice(0, LIST_DESCRIPTION_EXCERPT_CHARS);
}

function slimImages(images) {
  if (!Array.isArray(images)) return null;
  const first = images.find((item) => {
    if (!item || typeof item !== 'object') return false;
    return (
      (typeof item.firebase_url === 'string' && item.firebase_url.trim()) ||
      (typeof item.url === 'string' && item.url.trim())
    );
  });
  if (!first) return null;
  const slim = {};
  if (typeof first.firebase_url === 'string' && first.firebase_url.trim()) {
    slim.firebase_url = first.firebase_url.trim();
  }
  if (typeof first.url === 'string' && first.url.trim()) slim.url = first.url.trim();
  if (typeof first.alt_text === 'string' && first.alt_text.trim()) {
    slim.alt_text = first.alt_text.trim();
  }
  return Object.keys(slim).length > 0 ? [slim] : null;
}

function slimSuppliedImages(value) {
  if (value === true) return true;
  if (Array.isArray(value) && value.length > 0) return true;
  return null;
}

function assignIfPresent(target, key, value) {
  if (value == null) return;
  if (typeof value === 'string' && !value.trim()) return;
  if (Array.isArray(value) && value.length === 0) return;
  target[key] = value;
}

export function toIslandListRow(row) {
  const payload = row?.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload
    : {};
  const slimPayload = {};
  const images = slimImages(payload.images);
  if (images) slimPayload.images = images;
  const suppliedImages = slimSuppliedImages(payload.supplied_images);
  if (suppliedImages != null) slimPayload.supplied_images = suppliedImages;
  assignIfPresent(slimPayload, 'supplied_at', payload.supplied_at);
  assignIfPresent(slimPayload, 'supplied_ids', payload.supplied_ids);
  assignIfPresent(slimPayload, 'nearest_city', payload.nearest_city);
  assignIfPresent(slimPayload, 'nearby_cities', payload.nearby_cities);
  assignIfPresent(slimPayload, 'location', payload.location);
  const description = excerptText(payload.description);
  if (description) slimPayload.description = description;

  const recorded = Array.isArray(row?.distance_m) ? row.distance_m.filter((value) => value != null) : [];
  const distanceM = recorded.length > 0 ? recorded : resolveRaceDistanceMeters(row);

  const translations = Array.isArray(row?.race_translations)
    ? row.race_translations
        .filter((translation) => translation && typeof translation.locale === 'string' && translation.locale)
        .map((translation) => {
          const slim = { locale: translation.locale };
          assignIfPresent(slim, 'name', translation.name);
          assignIfPresent(slim, 'type_local', translation.type_local);
          assignIfPresent(slim, 'distance_verbose', translation.distance_verbose);
          const translationDescription = excerptText(translation.description);
          if (translationDescription) slim.description = translationDescription;
          return slim;
        })
    : [];

  return {
    id: row?.id ?? null,
    domain_name: row?.domain_name ?? null,
    county: row?.county ?? null,
    race_type: row?.race_type ?? null,
    origin_country: row?.origin_country ?? null,
    race_dates: row?.race_dates ?? null,
    latitude: row?.latitude ?? null,
    longitude: row?.longitude ?? null,
    distance_m: distanceM,
    website: row?.website ?? null,
    payload: slimPayload,
    race_translations: translations,
  };
}

export function toIslandListRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => toIslandListRow(row));
}

export function publishRaceListDataset(body) {
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 20);
  const dir = raceListDatasetDir();
  mkdirSync(dir, { recursive: true });
  const filename = `${hash}.json`;
  const file = path.join(dir, filename);
  if (!existsSync(file)) writeFileSync(file, body);
  return `${RACE_LIST_DATA_URL_PREFIX}${filename}`;
}

/**
 * @param {unknown[]} rows
 * @param {{ inlineMaxBytes?: number }} [options]
 * @returns {{ slimRows: object[], localRows?: object[], localRowsUrl?: string }}
 */
export function prepareLocalDataset(rows, options = {}) {
  const slimRows = toIslandListRows(rows);
  const body = JSON.stringify(slimRows);
  const inlineMax = options.inlineMaxBytes ?? ISLAND_LOCAL_ROWS_INLINE_MAX_BYTES;
  if (Buffer.byteLength(body) <= inlineMax) {
    return { slimRows, localRows: slimRows };
  }
  return { slimRows, localRowsUrl: publishRaceListDataset(body) };
}

function comparableYmd(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/** Same default window the island applies when autoPopulateDateRange is on. */
export function defaultIslandDateWindow(now = new Date()) {
  const start = comparableYmd(now);
  const endDate = new Date(now);
  endDate.setFullYear(endDate.getFullYear() + 1);
  return { start, end: comparableYmd(endDate) };
}

/**
 * Page 1 of a local dataset. Matches the island's client sort for the default
 * date window so the next page continues this list.
 */
export function orderIslandRowsForDefaultWindow(rows, now = new Date()) {
  const { start, end } = defaultIslandDateWindow(now);
  const filtered = (Array.isArray(rows) ? rows : []).filter((row) =>
    nextRaceDateWithinBounds(row?.race_dates, start, end),
  );
  filtered.sort((left, right) => compareRaceRowsByRelevantDate(left, right, start, end));
  return filtered;
}
