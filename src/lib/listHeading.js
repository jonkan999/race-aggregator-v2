/**
 * Calendar and browse list titles.
 *
 * One pattern for every list scope, native and English:
 * keyword, then the locative place, then the year or year range,
 * then the race count, then the brand.
 * The H1 is the keyword and place only, so it stays consistent with the
 * title and is never the same string.
 *
 * Pure JS so node --test can import it. Templates live in config/list-heading.json.
 */

import { nextRaceDateWithinBounds } from './upcomingRaceWindow.ts';

export const LIST_TITLE_TARGET = 60;
export const LIST_TITLE_HARD_MAX = 70;
export const LIST_COUNT_MIN = 3;

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function fill(template, values) {
  return clean(String(template ?? '').replace(/\{(\w+)\}/g, (_, key) => values[key] ?? ''));
}

function fold(value) {
  return clean(value).toLocaleLowerCase();
}

/** CLDR-style plural category for count nouns (locale rule ids from list-heading.json). */
export function pluralCategory(rule, count) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  const mod10 = n % 10;
  const mod100 = n % 100;
  switch (rule) {
    case 'pl':
      if (n === 1) return 'one';
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
      return 'many';
    case 'cs':
    case 'sk':
      if (n === 1) return 'one';
      if (n >= 2 && n <= 4) return 'few';
      return 'many';
    case 'sr':
    case 'ru':
    case 'slavic':
      if (mod10 === 1 && mod100 !== 11) return 'one';
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
      return 'many';
    case 'lt':
      if (mod10 === 1 && mod100 !== 11) return 'one';
      if (mod10 >= 2 && mod10 <= 9 && (mod100 < 11 || mod100 > 19)) return 'few';
      return 'many';
    case 'lv':
      if (mod10 === 0 || (mod100 >= 11 && mod100 <= 19)) return 'zero';
      if (mod10 === 1 && mod100 !== 11) return 'one';
      return 'other';
    case 'ro':
      if (n === 1) return 'one';
      if (n === 0 || (n % 100 >= 1 && n % 100 <= 19)) return 'few';
      return 'many';
    default:
      return n === 1 ? 'one' : 'other';
  }
}

export function nounForCount(count, template) {
  const nouns = template?.nouns ?? {};
  const rule = template?.plural || 'one-other';
  const category = pluralCategory(rule, count);
  if (category === 'zero' && nouns.zero) return nouns.zero;
  return nouns[category] ?? nouns.other ?? nouns.many;
}

export function countClause(count, template) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < LIST_COUNT_MIN) return '';
  const noun = clean(nounForCount(n, template));
  if (!noun) return '';
  return `(${n} ${noun})`;
}

/**
 * Attach the race noun to a type label. A label that already contains the
 * stem ("Tidslopp", "Bieg uliczny", "Zeitlauf") is left as it is.
 * Multi-word labels are never glued into one token.
 */
export function attachTypeNoun(label, template) {
  const name = clean(label);
  if (!name) return '';
  const noun = clean(template?.type_noun);
  const stem = fold(template?.type_stem || noun);
  if (!noun || (stem && fold(name).includes(stem))) return name;
  const mode = template?.type_mode || 'space';
  if (mode === 'hyphen' && !name.includes(' ')) return `${name}-${noun}`;
  if (mode === 'glue' && !name.includes(' ')) return `${name}${noun}`;
  return `${name} ${noun}`;
}

export function keywordForScope({ template, kind, label, secondaryLabel }) {
  const base = clean(template?.keyword);
  const primary = clean(label);
  const secondary = clean(secondaryLabel);
  if (kind === 'category') return primary || base;
  if (kind === 'race_type') return attachTypeNoun(primary, template) || base;
  if (kind === 'race_type_category') {
    const typed = attachTypeNoun(secondary, template);
    return clean(`${primary} ${typed}`) || base;
  }
  if (kind === 'race_type_county' || kind === 'race_type_month' || kind === 'race_type_city') {
    return attachTypeNoun(secondary, template) || base;
  }
  return base;
}

function boundsDigits(bounds) {
  if (!bounds) return { from: '', to: '' };
  const from = String(bounds.dateFrom ?? bounds.from ?? bounds.start ?? '').replaceAll('-', '');
  const to = String(bounds.dateTo ?? bounds.to ?? bounds.end ?? '').replaceAll('-', '');
  return {
    from: /^\d{8}$/.test(from) ? from : '',
    to: /^\d{8}$/.test(to) ? to : '',
  };
}

export function yearLabelFromRows(rows, bounds) {
  const { from, to } = boundsDigits(bounds);
  let min = Infinity;
  let max = -Infinity;
  for (const row of Array.isArray(rows) ? rows : []) {
    const date = nextRaceDateWithinBounds(row?.race_dates, from || null, to || null);
    if (!date || date.length < 4) continue;
    const year = Number(date.slice(0, 4));
    if (!Number.isFinite(year)) continue;
    if (year < min) min = year;
    if (year > max) max = year;
  }
  if (!Number.isFinite(min) && from && to) {
    min = Number(from.slice(0, 4));
    max = Number(to.slice(0, 4));
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return '';
  return min === max ? String(min) : `${min}\u2013${max}`;
}

/**
 * Title and H1 for one list page.
 * Brand is omitted first when the title would pass the 60-character target.
 * The count is omitted next when the title would pass 70.
 */
export function composeListHeading({ keyword, place, yearLabel, count, template, brand }) {
  const head = clean(`${clean(keyword)} ${clean(place)}`);
  const year = clean(yearLabel);
  const h1 = head;
  const core = clean(`${head} ${year}`);
  const counted = countClause(count, template);
  const withCount = counted ? `${core} ${counted}` : core;
  const brandName = clean(brand);
  const withBrand = brandName ? `${withCount} | ${brandName}` : withCount;
  let title = withBrand;
  if (brandName && title.length > LIST_TITLE_TARGET) title = withCount;
  if (counted && title.length > LIST_TITLE_HARD_MAX) title = core;
  return {
    title,
    h1,
    brandIncluded: Boolean(brandName) && title === withBrand,
    countIncluded: Boolean(counted) && title.includes(counted),
  };
}

/**
 * Cached or stored SEO titles lose to the composer. Descriptions stay.
 */
export function withComposerHeading(cached, composed) {
  const description = cached?.metaDescription ?? cached?.meta_description ?? cached?.description ?? '';
  return {
    title: composed.title,
    h1: composed.h1,
    metaDescription: description,
    paragraph: cached?.paragraph ?? '',
  };
}
