function textValue(value) {
  return String(value ?? '').trim();
}

/**
 * Locale suffix for collector-synced `training_plans_processed_{code}.json` files.
 *
 * @param {object} params
 * @param {string} params.countryCode
 * @param {Record<string, unknown> | null | undefined} [params.nativeContent]
 * @param {'native' | 'en'} params.locale
 */
export function trainingPlansProcessedLocaleCode({ countryCode, nativeContent, locale }) {
  if (locale === 'en') return 'en';

  const primaryLanguage = textValue(nativeContent?.primary_language).toLowerCase();
  if (primaryLanguage === 'en') return 'en';

  const languageCode = textValue(nativeContent?.country_language_code) || textValue(countryCode);
  const base = languageCode.split('-')[0].toLowerCase();
  if (base === 'en') return 'en';

  return languageCode;
}

/** Ordered suffixes to try on disk when the primary artifact name is missing. */
export function trainingPlansProcessedLocaleFallbacks({ countryCode, nativeContent, locale }) {
  const primary = trainingPlansProcessedLocaleCode({ countryCode, nativeContent, locale });
  const fallbacks = [primary];
  if (primary.includes('-')) {
    const base = primary.split('-')[0];
    if (base && !fallbacks.includes(base)) fallbacks.push(base);
  }
  return fallbacks;
}