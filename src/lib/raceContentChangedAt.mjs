// Sitemap lastmod and og:updated_time. These dates come from the race record.
// Supabase `updated_at` is the seed write time (and a full reseed bumps every row),
// so it is not a content change.

import { isPastEdition } from './pastEdition.js';

/** `YYYY-MM-DD` from `YYYYMMDD`, `YYYY-MM-DD`, or an ISO datetime. */
export function isoDate(value) {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return null;
  const text = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(text.replaceAll('-', ''));
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return null;
}

export function todayIsoUtc(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Last day the published race content changed.
 * `content_changed_at` is the collector stamp (moves only when the hashed page
 * fields change). Until that field is synced, the later of `created_date` and
 * `supplied_at` is the real date already stored on the race — not the build time.
 */
export function contentChangedOn(race) {
  if (!race || typeof race !== 'object') return null;
  const explicit = isoDate(race.content_changed_at);
  if (explicit) return explicit;
  const dates = [isoDate(race.created_date), isoDate(race.supplied_at)].filter(Boolean);
  dates.sort();
  return dates.at(-1) ?? null;
}

function raceDateEntries(race) {
  const raw = Array.isArray(race?.race_dates) ? race.race_dates : [];
  const entries = [];
  for (const entry of raw) {
    if (!Array.isArray(entry)) continue;
    const startIso = isoDate(entry[0]);
    const endIso = isoDate(entry[1]) || startIso;
    if (!startIso) continue;
    entries.push({ startIso, endIso });
  }
  return entries;
}

/**
 * Dates the race page shows: the next edition when one is today or later,
 * otherwise the latest edition (up to three for a series). Matches
 * `selectDisplayDateEntries` in raceDetail.ts.
 */
export function displayedDateEntries(race, todayIso = todayIsoUtc()) {
  const entries = raceDateEntries(race);
  if (entries.length <= 1) return entries;
  const sorted = [...entries].sort((left, right) => left.startIso.localeCompare(right.startIso));
  const upcoming = sorted.filter((entry) => entry.startIso >= todayIso);
  const isSeries = race?.is_series === true;
  if (upcoming.length > 0) return upcoming.slice(0, isSeries ? 3 : 1);
  return isSeries ? sorted.slice(-3) : [sorted[sorted.length - 1]];
}

/** True when the edition shown on the page has already ended. */
export function racePageIsPast(race, todayIso = todayIsoUtc()) {
  return isPastEdition(displayedDateEntries(race, todayIso), todayIso);
}
