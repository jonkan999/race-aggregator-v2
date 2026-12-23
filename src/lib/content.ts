import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { resolveMarketDataRoot } from './market';
import { loadPlaceForms } from './placeFormsLoad';
import type { PlaceForms } from './placePhrases';
import { slugify } from './slugify';
import {
  hasEnglishLocaleMirror,
  isNativeEnglishMarket as isNativeEnglishMarketOnDisk,
} from './marketLocale.shared.mjs';

export type Locale = 'native' | 'en';

export type IndexYaml = {
  accessibility?: {
    main_navigation_label?: string;
    breadcrumb_label?: string;
    back_to_top_label?: string;
    social_facebook_label?: string;
    social_instagram_label?: string;
    social_youtube_label?: string;
    social_tiktok_label?: string;
  };
  navigation?: Record<string, string>;
  auxiliary_pages?: Record<string, string>;
  about_us?: {
    title?: string;
    meta_description?: string;
    content?: {
      intro?: string;
      mission?: string;
      story?: string;
      closing?: string;
      features?: Array<{ title?: string; description?: string }>;
    };
  };
  contact?: {
    title?: string;
    meta_description?: string;
    content?: {
      intro?: string;
      email?: { title?: string; address?: string; description?: string };
      social?: { title?: string; description?: string };
      feedback?: { title?: string; description?: string };
    };
  };
  privacy_page?: {
    title?: string;
    meta_description?: string;
    last_updated_label?: string;
    last_updated_date?: string;
    contact_intro?: string;
    contact_email?: string;
    sections?: Array<{
      title?: string;
      intro?: string;
      bullets?: string[];
    }>;
  };
  race_list_name?: string;
  page_name?: string;
  base_url?: string;
  title?: string;
  country_native?: string;
  country?: string;
  country_code?: string;
  country_language?: string;
  country_language_code?: string;
  /** When `en`, the site is native English at `/` with no `/en/` mirror. */
  primary_language?: string;
  /** Native locative phrases. Attached at load time for the native locale. */
  place_forms?: PlaceForms;
  race_list_title?: string;
  race_list_meta_description_1?: string;
  race_list_meta_description_2?: string;
  race_card_cta_text?: string;
  pagination?: {
    results_text?: string;
    events_text?: string;
    previous_text?: string;
    next_text?: string;
    page_text?: string;
    of_text?: string;
  };
  map_toggle_desktop?: string;
  map_toggle_desktop_active?: string;
  map_toggle_mobile?: string;
  map_toggle_mobile_list?: string;
  map?: {
    show_map?: string;
    show_list?: string;
    map?: string;
    list?: string;
  };
  mapbox_center?: { latitude?: number; longitude?: number };
  mapbox_zoom?: string;
  county_mapping?: Record<string, string>;
  filter_county?: string;
  filter_race_type?: string;
  filter_categories?: string;
  filter_months?: string;
  filter_distance?: string;
  filter_date_from?: string;
  filter_date_to?: string;
  /** Link label to switch to the other locale’s race list (set in each locale file). */
  alternate_locale_link_text?: string;
  footer?: {
    races_heading?: string;
    tools_heading?: string;
    about_heading?: string;
    privacy?: string;
    copyright_year?: string;
    site_name?: string;
    rights_text?: string;
    social_links?: Record<string, string>;
  };
  month_mapping?: Record<string, string>;
  type_options?: Record<string, string>;
  /** Optional native slug source per race type key; display text stays in `type_options`. */
  type_slug_source?: Record<string, string>;
  browse_by_category?: {
    button?: string;
    helper_text?: string;
    overview?: string;
    counties?: string;
    cities?: string;
    months?: string;
    types?: string;
    categories?: string;
    neighboring?: string;
  };
  browse_overview?: { title?: string; meta_description?: string };
  browse_categories?: { title?: string; meta_description?: string };
  home_tools?: {
    measure_route?: { description?: string };
    training_plans?: { description?: string };
    racetime_estimator?: { description?: string };
    pace_calculator?: { description?: string };
  };
  auth_modal?: Record<string, string>;
  newsletter_popup?: Record<string, unknown>;
  submission_flow?: Record<string, string>;
  /** Copy + accent for `scripts/build-supabase-auth-templates.mjs` (GoTrue HTML). */
  supabase_auth_email?: {
    site_name?: string;
    primary_color?: string;
    shared?: {
      greeting?: string;
      closing_salutation?: string;
      link_fallback_intro?: string;
    };
    confirm_signup?: { body?: string; button_label?: string; ignore_note?: string };
    reset_password?: { body?: string; button_label?: string; ignore_note?: string };
    change_email?: { body?: string; button_label?: string; ignore_note?: string };
  };
  seo_templates?: {
    title_parts?: Record<string, string>;
    paragraph_templates?: Record<string, string>;
    browse_page_templates?: Record<
      string,
      {
        title?: string;
        meta_description?: string;
        h1?: string;
        paragraph?: string;
      }
    >;
  };
  important_keywords_racelist?: string[];
  seo_generation?: {
    browse_model?: string;
    browse_system_prompt?: string;
    browse_guidance?: Record<string, string>;
  };
  browse_seo_indexing?: {
    county_pages?: {
      enabled?: boolean;
      min_race_count?: number;
    };
    city_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      require_qualified_city?: boolean;
    };
    month_pages?: {
      enabled?: boolean;
      min_race_count?: number;
    };
    race_type_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_race_type_keys?: string[];
    };
    category_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_category_keys?: string[];
    };
    race_type_category_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_race_type_keys?: string[];
      allowed_category_keys?: string[];
    };
    race_type_county_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_race_type_keys?: string[];
    };
    race_type_month_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_race_type_keys?: string[];
    };
    race_type_city_pages?: {
      enabled?: boolean;
      min_race_count?: number;
      allowed_race_type_keys?: string[];
      require_qualified_city?: boolean;
    };
  };
  section_race_card_category_prefix?: string;
  section_race_card_category_suffix?: string;
  section_race_card_header_separator?: string;
  section_race_card_header_region_default?: string;
  race_page_folder_name?: string;
  race_page_alt_prefix?: string;
  alt_prefix?: string;
  [key: string]: unknown;
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let cachedCountryCodes: string[] | null = null;
const indexYamlCache = new Map<string, IndexYaml>();
const raceListSlugCountryCache = new Map<Locale, Map<string, string>>();

function resolveContentPlaceholders(value: unknown): unknown {
  const replacements: Record<string, string> = {
    CURRENT_YEAR: String(new Date().getFullYear()),
  };

  if (typeof value === 'string') {
    return value.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key: string) => {
      return replacements[key] ?? match;
    });
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveContentPlaceholders(item));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        resolveContentPlaceholders(item),
      ]),
    );
  }

  return value;
}

function dataCountriesDir(): string {
  return resolveMarketDataRoot(path.join(repoRoot, 'data', 'countries'));
}

export function listCountryCodes(): string[] {
  if (cachedCountryCodes) return [...cachedCountryCodes];
  const dir = dataCountriesDir();
  if (!fs.existsSync(dir)) return [];
  cachedCountryCodes = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'int')
    .map((d) => d.name)
    .filter((code) => fs.existsSync(path.join(dir, code, 'index.yaml')));
  return [...cachedCountryCodes];
}

/** Native-English markets (`primary_language: en`) publish only at `/`. */
export function isNativeEnglishMarket(countryCode: string): boolean {
  return isNativeEnglishMarketOnDisk(dataCountriesDir(), countryCode);
}

/** English `/en/*` mirror routes use `merged_index_int.yaml` when present. */
export function hasEnglishMerge(countryCode: string): boolean {
  return hasEnglishLocaleMirror(dataCountriesDir(), countryCode);
}

export function loadIndexYaml(countryCode: string, locale: Locale): IndexYaml {
  const cacheKey = `${countryCode}:${locale}`;
  const cached = indexYamlCache.get(cacheKey);
  if (cached) return cached;

  const base = path.join(dataCountriesDir(), countryCode);
  const file =
    locale === 'en'
      ? path.join(base, 'merged_index_int.yaml')
      : path.join(base, 'index.yaml');

  if (!fs.existsSync(file)) {
    throw new Error(`Missing content file: ${file}`);
  }

  const raw = fs.readFileSync(file, 'utf8');
  const doc = yaml.load(raw) as IndexYaml;
  if (!doc || typeof doc !== 'object') {
    throw new Error(`Invalid YAML: ${file}`);
  }

  const resolved = resolveContentPlaceholders(doc) as IndexYaml;
  if (typeof resolved.base_url === 'string' && resolved.base_url.trim()) {
    resolved.base_url = toServingBaseUrl(resolved.base_url);
  }
  if (locale === 'native') {
    resolved.place_forms = loadPlaceForms(countryCode) ?? undefined;
  }
  indexYamlCache.set(cacheKey, resolved);
  return resolved;
}

export function nativeTranslationLocale(countryCode: string): string {
  const content = loadIndexYaml(countryCode, 'native');
  const locale = String(content.country_language_code ?? countryCode).trim().toLowerCase();
  return locale || countryCode;
}

export function raceListSlug(content: IndexYaml, countryCode: string): string {
  const primaryLabel = String(content.navigation?.['race-list'] ?? '').trim();
  const fallbackLabel = String(content.race_list_name ?? content.page_name ?? '').trim();
  return slugify(primaryLabel, countryCode)
    || slugify(fallbackLabel, countryCode)
    || 'race-calendar';
}

function activeMarketCodeFromEnv(): string | null {
  const code = process.env.MARKET_CODE?.trim().toLowerCase();
  return code || null;
}

export function findCountryByRaceListSlug(raceList: string, locale: Locale): string | null {
  const normalizedSlug = raceList.trim().toLowerCase();
  if (!normalizedSlug) return null;

  // One Vercel project per MARKET_CODE: native `/laufkalender/` (and the same slug
  // label in another market) must resolve to the deploying market, not the last
  // country code in listCountryCodes() that shares the slug.
  const activeMarket = activeMarketCodeFromEnv();
  if (activeMarket) {
    const activeContent = loadIndexYaml(activeMarket, locale);
    if (raceListSlug(activeContent, activeMarket) === normalizedSlug) {
      return activeMarket;
    }
  }

  let cache = raceListSlugCountryCache.get(locale);
  if (!cache) {
    cache = new Map<string, string>();
    for (const country of listCountryCodes()) {
      const content = loadIndexYaml(country, locale);
      const slug = raceListSlug(content, country);
      if (!cache.has(slug)) {
        cache.set(slug, country);
      }
    }
    raceListSlugCountryCache.set(locale, cache);
  }
  return cache.get(normalizedSlug) ?? null;
}

/**
 * Public production routing is market-scoped per domain:
 * native pages live at `/...` and English pages live at `/en/...`.
 */
export function publicLocaleBasePrefix(locale: Locale): string {
  return locale === 'en' ? '/en/' : '/';
}

/**
 * Country-aware prefix helper retained for market-specific content code.
 * Public IA should still be modeled as native `/...` and English `/en/...`.
 */
export function localeBasePrefix(countryCode: string, locale: Locale): string {
  return publicLocaleBasePrefix(locale);
}

export { slugify };

/**
 * Production apex domains 308-redirect to www, so every absolute URL we emit
 * (canonical, hreflang, OG, schema, cross-market links) uses the www host.
 * Returns the URL with a trailing slash, matching the YAML convention.
 */
export function toServingBaseUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (!url.hostname.startsWith('www.') && url.hostname.split('.').length === 2) {
      url.hostname = `www.${url.hostname}`;
    }
    return `${url.protocol}//${url.host}/`;
  } catch {
    return value;
  }
}
