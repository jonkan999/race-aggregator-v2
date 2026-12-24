/**
 * Shared bot / crawler detection for analytics tracking (API + browser).
 * Plain JS so node --test and Vercel API handlers can import it directly.
 */

/** Substrings matched case-insensitively against User-Agent (and similar) strings. */
export const BOT_USER_AGENT_MARKERS = [
  'meta-externalagent',
  'facebookexternalhit',
  'facebookcatalog',
  'bingpreview',
  'bytespider',
  'gptbot',
  'claudebot',
  'semrush',
  'ahrefs',
  'mj12bot',
  'dotbot',
  'yandex',
  'petalbot',
  'applebot',
  'googlebot',
  'google-inspectiontool',
  'headlesschrome',
  'phantomjs',
  'slurp',
  'baiduspider',
  'duckduckbot',
  'ia_archiver',
  'lighthouse',
  'pagespeed',
  'pingdom',
  'prerender',
  'rogerbot',
  'screaming frog',
  'sistrix',
  'ubermetrics',
];

const BOT_UA_PATTERN = new RegExp(
  [
    ...BOT_USER_AGENT_MARKERS.map((marker) => marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    '\\bbot\\b',
    '\\bcrawler\\b',
    '\\bspider\\b',
    'crawl',
    '\\bheadless\\b',
  ].join('|'),
  'i',
);

/**
 * @param {string | null | undefined} userAgent
 * @returns {boolean}
 */
export function isBotUserAgent(userAgent) {
  const ua = String(userAgent ?? '').trim();
  if (!ua) return false;
  return BOT_UA_PATTERN.test(ua);
}

/**
 * @param {Record<string, string | string[] | undefined> | null | undefined} headers
 * @returns {boolean}
 */
export function requestLooksLikeBot(headers) {
  if (!headers || typeof headers !== 'object') return false;

  const normalized = Object.create(null);
  for (const [key, value] of Object.entries(headers)) {
    const text = Array.isArray(value) ? value.join(' ') : String(value ?? '');
    normalized[String(key).toLowerCase()] = text;
  }

  if (isBotUserAgent(normalized['user-agent'])) return true;

  // Operators and preview tools sometimes send these without a classic bot UA.
  if (normalized['x-purpose']?.toLowerCase() === 'preview') return true;
  if (normalized['x-fb-http-engine'] || normalized['x-fb-signature']) return true;
  if (normalized['from']?.toLowerCase().includes('googlebot')) return true;

  return false;
}

/**
 * Browser-only heuristic (call only when `typeof navigator !== 'undefined'`).
 * @returns {boolean}
 */
export function browserLooksLikeBot() {
  if (typeof navigator === 'undefined') return false;
  if (navigator.webdriver) return true;
  if (isBotUserAgent(navigator.userAgent)) return true;

  // Headless / automation hints without naming every vendor.
  if (navigator.userAgent.includes('HeadlessChrome')) return true;
  if (typeof navigator.languages !== 'undefined' && navigator.languages.length === 0) {
    return true;
  }

  return false;
}