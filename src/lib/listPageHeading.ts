/**
 * Server-side list heading. Loads the per-market template and the locative
 * place form, then calls the pure composer. Imported by Astro pages only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import type { IndexYaml, Locale } from './content';
import {
  composeListHeading,
  keywordForScope,
  withComposerHeading,
  yearLabelFromRows,
} from './listHeading.js';
import { inPhrase, type PlaceForms } from './placePhrases';
import { qualifiedCitiesEntriesFromParsed } from './qualifiedCitiesParse.js';

export type ListScope =
  | 'country'
  | 'county'
  | 'city'
  | 'month'
  | 'category'
  | 'neighbor'
  | 'race_type'
  | 'race_type_category'
  | 'race_type_county'
  | 'race_type_month'
  | 'race_type_city';

type HeadingTemplate = {
  keyword?: string;
  preposition?: string;
  country_preposition?: string;
  month_preposition?: string;
  type_noun?: string;
  type_stem?: string;
  type_mode?: string;
  plural?: string;
  nouns?: { one?: string; few?: string; many?: string; other?: string };
  neighbor_place?: string;
  county_collision?: string;
  region_word?: string;
};

type HeadingConfig = {
  english?: HeadingTemplate;
  markets?: Record<string, { native?: HeadingTemplate; en?: HeadingTemplate }>;
};

type HeadingBounds = {
  dateFrom?: string;
  dateTo?: string;
  from?: string;
  to?: string;
  start?: string;
  end?: string;
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let configCache: HeadingConfig | null = null;
const cityNameCache = new Map<string, Set<string>>();

function clean(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function fill(template: string, values: Record<string, string>): string {
  return clean(template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? ''));
}

function fold(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function loadConfig(): HeadingConfig {
  if (configCache) return configCache;
  const file = path.join(repoRoot, 'config', 'list-heading.json');
  configCache = JSON.parse(fs.readFileSync(file, 'utf8')) as HeadingConfig;
  return configCache;
}

export function listHeadingTemplate(countryCode: string, locale: Locale): HeadingTemplate {
  const config = loadConfig();
  const market = config.markets?.[countryCode.toLowerCase()] ?? {};
  if (locale === 'en') return { ...(config.english ?? {}), ...(market.en ?? {}) };
  const native = market.native;
  if (!native?.keyword) {
    throw new Error(`Missing config/list-heading.json template for ${countryCode}/${locale}.`);
  }
  return native;
}

function qualifiedCityNames(countryCode: string): Set<string> {
  const code = countryCode.toLowerCase();
  const cached = cityNameCache.get(code);
  if (cached) return cached;
  const names = new Set<string>();
  const file = path.join(repoRoot, 'data', 'countries', code, 'qualified_cities.yaml');
  if (fs.existsSync(file)) {
    const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
    for (const city of qualifiedCitiesEntriesFromParsed(parsed)) {
      for (const value of [city?.name, city?.original_name]) {
        const folded = fold(String(value ?? ''));
        if (folded) names.add(folded);
      }
    }
  }
  cityNameCache.set(code, names);
  return names;
}

function countryPlace(template: HeadingTemplate, forms: PlaceForms | null | undefined, locale: Locale, marketName: string): string {
  if (locale === 'en') return clean(`${template.preposition ?? 'in'} ${marketName}`);
  if (forms?.inflected) {
    const phrase = clean(forms.country?.in) || inPhrase(forms, marketName) || '';
    if (phrase && !phrase.startsWith('—')) return phrase;
  }
  const prep = template.country_preposition || template.preposition || '';
  return clean(`${prep} ${marketName}`);
}

function namedPlace(template: HeadingTemplate, forms: PlaceForms | null | undefined, locale: Locale, label: string): string {
  if (locale !== 'en' && forms?.inflected) {
    const phrase = inPhrase(forms, label);
    if (phrase) return phrase;
  }
  return clean(`${template.preposition ?? ''} ${label}`);
}

function monthPlace(
  template: HeadingTemplate,
  forms: PlaceForms | null | undefined,
  locale: Locale,
  label: string,
  monthKey: string | undefined,
): string {
  if (locale !== 'en' && forms?.inflected) {
    const key = String(monthKey ?? '').padStart(2, '0');
    const entry = forms.months?.[key] ?? forms.months?.[String(monthKey ?? '')];
    const stored = clean(entry?.in);
    if (stored) return stored;
    const phrase = inPhrase(forms, label);
    if (phrase && !phrase.startsWith('—')) return phrase;
  }
  const prep = template.month_preposition || template.preposition || '';
  return clean(`${prep} ${label}`);
}

function countyPlace(args: {
  template: HeadingTemplate;
  forms: PlaceForms | null | undefined;
  locale: Locale;
  label: string;
  countyKey?: string;
  collide: boolean;
}): string {
  const stem = clean(args.countyKey) || args.label;
  if (args.collide && args.template.county_collision) {
    return fill(args.template.county_collision, { label: args.label, stem, name: args.label });
  }
  const place = namedPlace(args.template, args.forms, args.locale, args.label);
  if (args.collide && args.template.region_word) return `${place} (${args.template.region_word})`;
  return place;
}

export function placeForListScope(args: {
  template: HeadingTemplate;
  forms?: PlaceForms | null;
  locale: Locale;
  kind: ListScope;
  label?: string;
  marketName: string;
  monthKey?: string;
  countyKey?: string;
  collide?: boolean;
}): string {
  const label = clean(args.label);
  const country = countryPlace(args.template, args.forms, args.locale, args.marketName);
  if (
    args.kind === 'country' ||
    args.kind === 'category' ||
    args.kind === 'race_type' ||
    args.kind === 'race_type_category'
  ) {
    return country;
  }
  if (args.kind === 'month' || args.kind === 'race_type_month') {
    return monthPlace(args.template, args.forms, args.locale, label, args.monthKey);
  }
  if (args.kind === 'neighbor') {
    const pattern = args.template.neighbor_place || `${args.template.preposition ?? ''} {name}`;
    return fill(pattern, { name: label });
  }
  if (args.kind === 'county' || args.kind === 'race_type_county') {
    return countyPlace({
      template: args.template,
      forms: args.forms,
      locale: args.locale,
      label,
      countyKey: args.countyKey,
      collide: Boolean(args.collide),
    });
  }
  return namedPlace(args.template, args.forms, args.locale, label);
}

export function renderListHeading(args: {
  countryCode: string;
  locale: Locale;
  content: IndexYaml;
  kind: ListScope;
  label?: string;
  secondaryLabel?: string;
  monthKey?: string;
  countyKey?: string;
  count: number;
  rows?: Array<{ race_dates?: unknown }>;
  bounds?: HeadingBounds;
}): { title: string; h1: string; brandIncluded: boolean; countIncluded: boolean } {
  const template = listHeadingTemplate(args.countryCode, args.locale);
  const forms = (args.content.place_forms as PlaceForms | undefined) ?? null;
  const marketName = args.locale === 'en'
    ? clean(args.content.country || args.content.country_native)
    : clean(args.content.country_native || args.content.country);
  const label = clean(args.label);
  const collide =
    (args.kind === 'county' || args.kind === 'race_type_county') &&
    qualifiedCityNames(args.countryCode).has(fold(label));
  const place = placeForListScope({
    template,
    forms,
    locale: args.locale,
    kind: args.kind,
    label,
    marketName,
    monthKey: args.monthKey,
    countyKey: args.countyKey,
    collide,
  });
  const keyword = keywordForScope({
    template,
    kind: args.kind,
    label,
    secondaryLabel: args.secondaryLabel,
  });
  return composeListHeading({
    keyword,
    place,
    yearLabel: yearLabelFromRows(args.rows, args.bounds),
    count: args.count,
    template,
    brand: args.content.page_name,
  });
}

export { withComposerHeading };
