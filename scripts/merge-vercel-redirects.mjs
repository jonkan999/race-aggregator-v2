#!/usr/bin/env node
/**
 * Merge hand-maintained files from config/redirects/*.json into vercel.json.
 *
 * This is intentionally separate from generate-market-routes.mjs so market
 * onboarding cannot wipe one-off SEO redirects. The deploy workflow runs this
 * before `vercel build` so the CLI sees the merged file.
 *
 * vercel.json already uses `routes` for WAF deny. When `routes` is present,
 * a top-level `redirects` key may be ignored, so this script also prepends
 * equivalent 308 `routes` entries.
 *
 * The committed vercel.json must stay a slim baseline (cache routes + filesystem
 * handle only). Without MARKET_CODE this script strips merged redirects instead
 * of merging every market, which would exceed Vercel's route budget at git deploy
 * validation. Production and preview builds set MARKET_CODE per Vercel project.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withManagedCacheRoutes } from './lib/vercel-cache-routes.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vercelPath = path.join(repoRoot, 'vercel.json');
const redirectsDir = path.join(repoRoot, 'config', 'redirects');

const MANAGED_REDIRECT_STATUSES = new Set([301, 308]);

export function listRedirectConfigFiles(dir = redirectsDir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(dir, name));
}

export function loadRedirectConfigs(dir = redirectsDir) {
  return listRedirectConfigFiles(dir).map((filePath) => {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      filePath,
      id: String(parsed.id ?? path.basename(filePath, '.json')),
      market: parsed.market ? String(parsed.market).toLowerCase() : '',
      redirects: Array.isArray(parsed.redirects) ? parsed.redirects : [],
      fallbackRoutes: Array.isArray(parsed.fallbackRoutes) ? parsed.fallbackRoutes : [],
    };
  });
}

/**
 * Keep only redirects that belong to the market being built. A config (or a single
 * redirect entry) with a `market` applies to that market only; entries without one
 * apply everywhere. Every market used to get every market's redirects, which pushed
 * vercel.json past Vercel's 2048-route limit once merged-duplicate redirects grew.
 */
export function filterConfigsForMarket(configs, market) {
  const code = String(market ?? '').trim().toLowerCase();
  if (!code) return configs;
  return configs
    .filter((config) => !config.market || config.market === code)
    .map((config) => ({
      ...config,
      redirects: config.redirects.filter(
        (redirect) => !redirect.market || String(redirect.market).toLowerCase() === code,
      ),
      fallbackRoutes: (config.fallbackRoutes ?? []).filter(
        (route) => !route.market || String(route.market).toLowerCase() === code,
      ),
    }));
}

const PATH_STAR = '/:path*';
const MAX_REDIRECT_HOPS = 10;

/** `/a/b/:path*`, `/a/b/` and `/a/b` all share the base `/a/b`. */
export function redirectBase(value) {
  let base = String(value ?? '');
  if (base.endsWith(PATH_STAR)) base = base.slice(0, -PATH_STAR.length);
  return base.replace(/\/+$/, '');
}

export function isSelfRedirect(redirect) {
  return redirectBase(redirect?.source) === redirectBase(redirect?.destination);
}

const ROUTE_PATH_STAR_TAIL = '(?:/(.*))?$';

/** True when a managed 308 route would send a URL to the same path (infinite loop). */
export function isSelfRedirectRoute(route) {
  if (!isManagedRedirectRoute(route)) return false;
  const loc = String(route.headers.Location);
  if (loc.endsWith('/$1')) {
    const destBase = loc.slice(0, -3);
    const { src } = route;
    if (src.startsWith('^') && src.endsWith(ROUTE_PATH_STAR_TAIL)) {
      const srcBase = src.slice(1, src.length - ROUTE_PATH_STAR_TAIL.length);
      if (srcBase === destBase) return true;
    }
  }
  if (!route.src.includes('(.*)')) {
    const exactMatch = route.src.match(/^\^(.+)\$$/);
    if (exactMatch && exactMatch[1] === loc.replace(/\/+$/, '')) return true;
  }
  return false;
}

function withoutSelfRedirectRoutes(routes) {
  return routes.filter((route) => !isSelfRedirectRoute(route));
}

/**
 * Make a redirect list safe to serve:
 *  - drop self-redirects (source base == destination base). They loop forever and make a live page
 *    unreachable (the collector used to emit them when a merge survivor flipped between runs);
 *  - collapse chains (a -> b, b -> c  =>  a -> c) so crawlers and users take a single 308;
 *  - drop redirects that sit on a cycle (a -> b -> a): there is no valid target to send them to.
 * Pure and order-preserving; unrelated redirects are returned untouched.
 */
export function sanitizeRedirects(redirects) {
  const live = redirects.filter((redirect) => !isSelfRedirect(redirect));
  const byBase = new Map();
  for (const redirect of live) {
    const base = redirectBase(redirect.source);
    if (!byBase.has(base)) byBase.set(base, redirect);
  }
  const resolved = [];
  for (const redirect of live) {
    let destination = redirect.destination;
    const seen = new Set([redirectBase(redirect.source)]);
    let cyclic = false;
    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
      const key = redirectBase(destination);
      const next = byBase.get(key);
      if (!next) break;
      if (seen.has(key)) {
        cyclic = true;
        break;
      }
      seen.add(key);
      // A fixed destination (no :path*) wins; two path-star redirects keep forwarding the suffix.
      destination = next.destination;
    }
    if (cyclic) continue;
    resolved.push(destination === redirect.destination ? redirect : { ...redirect, destination });
  }
  return resolved;
}

// A slug that can sit inside a regex alternation and a path-to-regexp `:slug(a|b)` group unescaped.
const GROUPABLE_SLUG = /^[A-Za-z0-9_-]+$/;
// Keep each grouped source well below Vercel's 4096-character limit on a route `src` / redirect `source`.
const MAX_GROUP_SOURCE_LENGTH = 2000;
const GROUPED_SOURCE = /^(.*)\/:slug\(([A-Za-z0-9_|-]+)\)\/:path\*$/;

/**
 * Shrink a sanitized redirect list without changing where any URL ends up, so a market with many
 * unpublished or merged races stays far below Vercel's 2048-route limit:
 *  - `/x` and `/x/` entries are dropped when `/x/:path*` already sends them to the same destination
 *    (the path-star route matches the bare path and the trailing slash too);
 *  - path-star redirects with one fixed destination (an unpublished race 308ing to its city calendar)
 *    are grouped per folder and destination into one `/folder/:slug(a|b|c)/:path*` redirect, which
 *    becomes one regex route `^/folder/(?:a|b|c)(?:/(.*))?$`.
 * Path-star to path-star redirects (merged duplicates) keep one entry each because their destinations
 * differ. A group sits at the position of its first member. The real-config equivalence test checks
 * that every original source still resolves to the same Location.
 */
export function compactRedirects(redirects) {
  const starByBase = new Map();
  for (const redirect of redirects) {
    if (!redirect.source.endsWith(PATH_STAR)) continue;
    const base = redirectBase(redirect.source);
    if (!starByBase.has(base)) starByBase.set(base, redirect);
  }
  const kept = redirects.filter((redirect) => {
    if (redirect.source.endsWith(PATH_STAR)) return true;
    const star = starByBase.get(redirectBase(redirect.source));
    return !(
      star &&
      !star.destination.endsWith(PATH_STAR) &&
      star.destination === redirect.destination &&
      star.permanent === redirect.permanent
    );
  });

  const out = [];
  const openGroups = new Map();
  for (const redirect of kept) {
    if (redirect.source.endsWith(PATH_STAR) && !redirect.destination.endsWith(PATH_STAR)) {
      const base = redirectBase(redirect.source);
      const cut = base.lastIndexOf('/');
      const prefix = base.slice(0, cut);
      const slug = base.slice(cut + 1);
      if (cut > 0 && GROUPABLE_SLUG.test(slug)) {
        const key = `${prefix}\u0000${redirect.destination}\u0000${redirect.permanent}`;
        let group = openGroups.get(key);
        if (group && group.slugs.includes(slug)) continue;
        if (!group || group.length + slug.length + 1 > MAX_GROUP_SOURCE_LENGTH) {
          group = { prefix, destination: redirect.destination, permanent: redirect.permanent, slugs: [], length: prefix.length + 20 };
          openGroups.set(key, group);
          out.push(group);
        }
        group.slugs.push(slug);
        group.length += slug.length + 1;
        continue;
      }
    }
    out.push(redirect);
  }

  return out.map((entry) => {
    if (!entry.slugs) return entry;
    const source =
      entry.slugs.length === 1
        ? `${entry.prefix}/${entry.slugs[0]}${PATH_STAR}`
        : `${entry.prefix}/:slug(${entry.slugs.join('|')})${PATH_STAR}`;
    return { source, destination: entry.destination, permanent: entry.permanent };
  });
}

export function vercelRedirectsFromConfigs(configs) {
  return sanitizeRedirects(
    configs.flatMap((config) =>
      config.redirects.map((redirect) => ({
        source: redirect.source,
        destination: redirect.destination,
        permanent: redirect.permanent !== false,
      })),
    ),
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redirectToRoute(redirect) {
  if (isSelfRedirect(redirect)) return null;

  const source = String(redirect.source ?? '');
  const destination = String(redirect.destination ?? '');
  const status = redirect.permanent === false ? 307 : 308;
  const pathStar = '/:path*';

  const grouped = GROUPED_SOURCE.exec(source);
  if (grouped && !destination.endsWith(pathStar)) {
    const [, prefix, alternatives] = grouped;
    return {
      src: `^${escapeRegex(prefix)}/(?:${alternatives})(?:/(.*))?$`,
      headers: { Location: destination },
      status,
    };
  }

  if (source.endsWith(pathStar) && destination.endsWith(pathStar)) {
    const sourceBase = source.slice(0, -pathStar.length);
    const destBase = destination.slice(0, -pathStar.length);
    return {
      src: `^${escapeRegex(sourceBase)}(?:/(.*))?$`,
      headers: { Location: `${destBase}/$1` },
      status,
    };
  }

  if (source.endsWith(pathStar)) {
    // Collapse-style redirect: any path under the prefix goes to one fixed destination.
    const sourceBase = source.slice(0, -pathStar.length);
    return {
      src: `^${escapeRegex(sourceBase)}(?:/(.*))?$`,
      headers: { Location: destination },
      status,
    };
  }

  return {
    src: `^${escapeRegex(source)}$`,
    headers: { Location: destination },
    status,
  };
}

function isManagedRedirectRoute(route) {
  return Boolean(route && MANAGED_REDIRECT_STATUSES.has(route.status) && route.headers?.Location);
}

/**
 * Fallback routes run after `{ handle: 'filesystem' }`, so they only fire when
 * no built page matches (e.g. legacy browse combinations that v2 does not
 * build). `src` is a raw regex; `destination` may use $1 captures.
 */
export function fallbackRoutesFromConfigs(configs) {
  return configs.flatMap((config) =>
    (config.fallbackRoutes ?? []).map((route) => ({
      src: String(route.src),
      headers: { Location: String(route.destination) },
      status: route.permanent === false ? 307 : 308,
    })),
  );
}

export function mergeVercelConfig(vercelJson, configs) {
  const redirects = compactRedirects(vercelRedirectsFromConfigs(configs)).filter(
    (redirect) => !isSelfRedirect(redirect),
  );
  const redirectRoutes = withoutSelfRedirectRoutes(
    redirects.map((redirect) => redirectToRoute(redirect)).filter(Boolean),
  );
  const existingRoutes = Array.isArray(vercelJson.routes) ? vercelJson.routes : [];
  const fsIndex = existingRoutes.findIndex((route) => route && route.handle === 'filesystem');
  const beforeFilesystem = fsIndex === -1 ? existingRoutes : existingRoutes.slice(0, fsIndex);
  const preservedRoutes = withManagedCacheRoutes(
    beforeFilesystem.filter((route) => !isManagedRedirectRoute(route)),
  );
  const fallbackRoutes = fallbackRoutesFromConfigs(configs);

  return {
    ...vercelJson,
    redirects,
    routes: [...redirectRoutes, ...preservedRoutes, { handle: 'filesystem' }, ...fallbackRoutes],
  };
}

function writeJsonIfChanged(filePath, value) {
  const next = `${JSON.stringify(value, null, 2)}\n`;
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (existing === next) return false;
  fs.writeFileSync(filePath, next, 'utf8');
  return true;
}

export function mergeVercelRedirects(args = {}) {
  const root = args.repoRoot ?? repoRoot;
  const target = args.vercelPath ?? path.join(root, 'vercel.json');
  const dir = args.redirectsDir ?? path.join(root, 'config', 'redirects');
  const vercelJson = JSON.parse(fs.readFileSync(target, 'utf8'));
  const market = String(args.market ?? process.env.MARKET_CODE ?? '').trim();
  const allConfigs = loadRedirectConfigs(dir);
  const configs = market ? filterConfigsForMarket(allConfigs, market) : [];
  const merged = mergeVercelConfig(vercelJson, configs);
  const changed = writeJsonIfChanged(target, merged);
  return { changed, redirectCount: merged.redirects.length, configs, market };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = mergeVercelRedirects();
  const names = result.configs.map((config) => config.id).join(', ') || '(none)';
  const marketNote = result.market ? '' : ' (baseline only; set MARKET_CODE to merge redirects)';
  console.log(
    result.changed
      ? `Merged ${result.redirectCount} durable redirect(s) from ${names} into vercel.json${marketNote}`
      : `vercel.json already contains ${result.redirectCount} durable redirect(s) from ${names}${marketNote}`,
  );
}
