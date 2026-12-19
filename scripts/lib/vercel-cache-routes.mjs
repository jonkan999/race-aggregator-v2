/**
 * Vercel `routes` entries that set Cache-Control before `{ handle: 'filesystem' }`.
 * Content-hashed or versioned static assets get long immutable TTLs; markers and
 * the race-list API use shorter CDN/browser policies. merge-vercel-redirects.mjs
 * replaces any prior managed cache routes with this list on every merge.
 */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export const VERCEL_CACHE_HEADER_ROUTES = [
  {
    src: '^/(common_images|icons)/(.*)$',
    headers: {
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
    },
    continue: true,
  },
  {
    src: '^/race-list-data/[\\da-f]{20}\\.json$',
    headers: {
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
    },
    continue: true,
  },
  {
    src: '^/markers-[a-z]{2}\\.json$',
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
    continue: true,
  },
  {
    src: '^/api/race-list$',
    headers: {
      'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=86400',
    },
    continue: true,
  },
];

export function isManagedCacheRoute(route) {
  return Boolean(
    route && route.continue === true && route.headers?.['Cache-Control'] && route.status == null,
  );
}

/** Drop generated cache routes and append the canonical list (order: WAF and other routes first). */
export function withManagedCacheRoutes(routes) {
  const preserved = routes.filter((route) => !isManagedCacheRoute(route));
  return [...preserved, ...VERCEL_CACHE_HEADER_ROUTES];
}