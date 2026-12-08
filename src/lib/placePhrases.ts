/**
 * Locative phrases and month case forms from collector `place_forms.yaml`.
 *
 * `in` is a complete phrase ("w Warszawie", "Magyarországon"). A missing phrase
 * on an inflected market becomes "— Name", never a preposition plus the nominative.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveMarketDataRoot } from './market';

export type PlaceFormEntry = {
  nominative?: string;
  locative?: string;
  in?: string;
  genitive?: string;
  from?: string;
  to?: string;
  aliases?: string[];
};

export type PlaceForms = {
  inflected?: boolean;
  near_pattern?: string;
  date_range?: {
    from_particle?: string;
    to_particle?: string;
    pattern?: string;
    single_pattern?: string;
  };
  country?: PlaceFormEntry;
  months?: Record<string, PlaceFormEntry>;
  regions?: Record<string, PlaceFormEntry>;
  cities?: Record<string, PlaceFormEntry>;
};

const SAFE_MARK = '—';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cache = new Map<string, PlaceForms | null>();

function countriesDir(): string {
  return resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
}

export function loadPlaceForms(countryCode: string): PlaceForms | null {
  const code = countryCode.trim().toLowerCase();
  if (cache.has(code)) return cache.get(code) ?? null;
  const file = path.join(countriesDir(), code, 'place_forms.yaml');
  if (!fs.existsSync(file)) {
    cache.set(code, null);
    return null;
  }
  const parsed = yaml.load(fs.readFileSync(file, 'utf8')) as PlaceForms | null;
  const forms = parsed && typeof parsed === 'object' ? parsed : null;
  cache.set(code, forms);
  return forms;
}

function norm(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function indexForms(forms: PlaceForms): Map<string, PlaceFormEntry> {
  const index = new Map<string, PlaceFormEntry>();
  const add = (key: string, entry: PlaceFormEntry | undefined) => {
    if (!entry) return;
    const names = [key, entry.nominative, ...(entry.aliases ?? [])];
    for (const name of names) {
      const folded = norm(String(name ?? ''));
      if (folded && !index.has(folded)) index.set(folded, entry);
    }
  };
  add(String(forms.country?.nominative ?? ''), forms.country);
  for (const [key, entry] of Object.entries(forms.regions ?? {})) add(key, entry);
  for (const [key, entry] of Object.entries(forms.cities ?? {})) add(key, entry);
  for (const [key, entry] of Object.entries(forms.months ?? {})) add(key, entry);
  return index;
}

export function lookupPlace(forms: PlaceForms | null | undefined, name: string): PlaceFormEntry | null {
  if (!forms || !name.trim()) return null;
  return indexForms(forms).get(norm(name)) ?? null;
}

export function locativeWord(forms: PlaceForms | null | undefined): string {
  const explicit = String(forms?.country?.locative ?? '').trim();
  if (explicit) return explicit;
  const phrase = String(forms?.country?.in ?? '').trim();
  if (!phrase) return '';
  return phrase.split(/\s+/).at(-1) ?? '';
}

export function inPhrase(forms: PlaceForms | null | undefined, name: string): string | null {
  const phrase = String(lookupPlace(forms, name)?.in ?? '').trim();
  if (phrase) return phrase;
  if (forms?.inflected && name.trim()) return `${SAFE_MARK} ${name.trim()}`;
  return null;
}

function fill(template: string, values: Record<string, string>): string {
  return template
    .replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function nearPhrase(forms: PlaceForms | null | undefined, name: string): string | null {
  const phrase = String(lookupPlace(forms, name)?.in ?? '').trim();
  const pattern = String(forms?.near_pattern ?? '').trim();
  if (phrase && pattern) return fill(pattern, { in: phrase, name: name.trim() });
  return inPhrase(forms, name);
}

function monthEntry(forms: PlaceForms, month: string): PlaceFormEntry | null {
  const key = month.padStart(2, '0');
  return forms.months?.[key] ?? forms.months?.[month] ?? lookupPlace(forms, month);
}

function monthCase(entry: PlaceFormEntry | null, role: 'from' | 'to' | 'in'): string {
  if (!entry) return '';
  if (role === 'from') return String(entry.from ?? entry.genitive ?? '').trim();
  if (role === 'to') return String(entry.to ?? entry.genitive ?? '').trim();
  return String(entry.in ?? '').trim();
}

export function formatDateRange(args: {
  forms?: PlaceForms | null;
  locale?: 'native' | 'en';
  yearFrom: number;
  monthFrom: string;
  yearTo: number;
  monthTo: string;
  fromParticle?: string;
  toParticle?: string;
  singleParticle?: string;
  monthName?: (monthKey: string) => string;
}): string {
  const {
    forms,
    locale = 'native',
    yearFrom,
    monthFrom,
    yearTo,
    monthTo,
    fromParticle = '',
    toParticle = '',
    singleParticle = '',
    monthName,
  } = args;
  const same = monthFrom.padStart(2, '0') === monthTo.padStart(2, '0') && yearFrom === yearTo;
  const useForms = Boolean(forms?.inflected) && locale !== 'en';
  const entryFrom = forms ? monthEntry(forms, monthFrom) : null;
  const entryTo = forms ? monthEntry(forms, monthTo) : null;
  const nominative = (entry: PlaceFormEntry | null, month: string) => {
    const stored = String(entry?.nominative ?? '').trim();
    if (stored) return stored;
    return String(monthName?.(month.padStart(2, '0')) ?? '').trim();
  };

  if (useForms && same) {
    const inn = monthCase(entryFrom, 'in');
    if (inn) {
      return fill(String(forms?.date_range?.single_pattern ?? '{in} {year}'), {
        in: inn,
        year: String(yearFrom),
        nominative: nominative(entryFrom, monthFrom),
      });
    }
    return `${nominative(entryFrom, monthFrom)} ${yearFrom}`.trim();
  }

  if (useForms && !same) {
    const from = monthCase(entryFrom, 'from');
    const to = monthCase(entryTo, 'to');
    if (from && to) {
      return fill(
        String(forms?.date_range?.pattern ?? '{from_particle} {from} {year_from} {to_particle} {to} {year_to}'),
        {
          from_particle: String(forms?.date_range?.from_particle ?? fromParticle).trim(),
          to_particle: String(forms?.date_range?.to_particle ?? toParticle).trim(),
          from,
          to,
          year_from: String(yearFrom),
          year_to: String(yearTo),
        },
      );
    }
    return `${nominative(entryFrom, monthFrom)} ${yearFrom} – ${nominative(entryTo, monthTo)} ${yearTo}`.trim();
  }

  const left = nominative(entryFrom, monthFrom);
  const right = nominative(entryTo, monthTo);
  if (same) {
    const particle = singleParticle.trim();
    const body = `${left} ${yearFrom}`.trim();
    return particle ? `${particle} ${body}` : body;
  }
  return `${fromParticle.trim()} ${left} ${yearFrom} ${toParticle.trim()} ${right} ${yearTo}`.replace(/\s+/g, ' ').trim();
}

export function regionHeading(args: {
  forms?: PlaceForms | null;
  locale?: 'native' | 'en';
  name: string;
  separator?: string;
}): { separator: string; region: string } {
  const { forms, locale = 'native', name, separator = '' } = args;
  if (locale !== 'en' && forms?.inflected) {
    return { separator: '', region: inPhrase(forms, name) ?? name.trim() };
  }
  const sep = separator.trim();
  return { separator: sep, region: name.trim() };
}

function endsWith(text: string, form: string): boolean {
  const needle = form.trim();
  return Boolean(needle) && text.toLocaleLowerCase().endsWith(needle.toLocaleLowerCase());
}

export function homeTitle(
  content: Record<string, unknown>,
  locale: 'native' | 'en' = 'native',
): string {
  const base = String(content.title ?? '').trim();
  const countryNative = String(content.country_native ?? '').trim();
  const countryEn = String(content.country ?? '').trim();
  const forms = (content.place_forms as PlaceForms | undefined) ?? null;
  const locative = locativeWord(forms);
  const phrase = String(forms?.country?.in ?? '').trim();
  const candidates = locale === 'en' ? [countryEn, countryNative] : [locative, phrase, countryNative, countryEn];
  if (candidates.some((candidate) => candidate && endsWith(base, candidate))) return base;
  if (locale !== 'en' && forms?.inflected) return base;
  const append = (locale === 'en' ? countryEn : countryNative) || countryNative || countryEn;
  return append ? `${base} ${append}`.trim() : base;
}

export function heroTitleParts(
  content: Record<string, unknown>,
  locale: 'native' | 'en' = 'native',
): { lead: string; accent: string } {
  const base = String(content.title ?? '').trim();
  const countryNative = String(content.country_native ?? '').trim();
  const countryEn = String(content.country ?? '').trim();
  const forms = (content.place_forms as PlaceForms | undefined) ?? null;
  const locative = locativeWord(forms);
  const phrase = String(forms?.country?.in ?? '').trim();
  const candidates = locale === 'en' ? [countryEn, countryNative] : [locative, countryNative, phrase, countryEn];
  for (const candidate of candidates) {
    if (!candidate || !endsWith(base, candidate)) continue;
    const longer = candidates.filter((item) => item && item.length > candidate.length && endsWith(base, item));
    const chosen = longer.sort((a, b) => b!.length - a!.length)[0] ?? candidate;
    const split = base.length - chosen.length;
    return { lead: base.slice(0, split).trim(), accent: base.slice(split) };
  }
  if (locale !== 'en' && forms?.inflected) return { lead: base, accent: '' };
  const accent = (locale === 'en' ? countryEn : countryNative) || countryNative || countryEn;
  return { lead: base, accent };
}

const PLACE_KINDS = new Set([
  'county',
  'city',
  'month',
  'race_type_county',
  'race_type_month',
  'race_type_city',
]);
const NEAR_KINDS = new Set(['city', 'race_type_city']);

export function placeTemplateValues(args: {
  forms?: PlaceForms | null;
  market: string;
  label: string;
  kind: string;
}): Record<string, string> {
  const { forms, market, label, kind } = args;
  let marketIn = '';
  if (forms?.inflected) {
    marketIn = inPhrase(forms, market) || String(forms.country?.in ?? '').trim() || `${SAFE_MARK} ${market}`.trim();
  }
  let labelPhrase = '';
  if (forms?.inflected && NEAR_KINDS.has(kind)) labelPhrase = nearPhrase(forms, label) ?? '';
  else if (forms?.inflected && PLACE_KINDS.has(kind)) labelPhrase = inPhrase(forms, label) ?? '';
  if (!labelPhrase && forms?.inflected && (PLACE_KINDS.has(kind) || NEAR_KINDS.has(kind))) {
    labelPhrase = `${SAFE_MARK} ${label}`.trim();
  }
  return {
    market_in: marketIn,
    label_in: labelPhrase,
    label_near: nearPhrase(forms, label) ?? labelPhrase,
    location_in: labelPhrase || marketIn,
  };
}
