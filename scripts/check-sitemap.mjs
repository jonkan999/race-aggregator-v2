#!/usr/bin/env node
// Fail the build when the sitemap index is incomplete, a listed URL is not a
// live 200, a past-dated race is included, or race lastmod coverage is under 90%.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { compileRedirectMatchers, isRedirectSource } from './lib/redirect-match.mjs';
import { racePageIsPast, todayIsoUtc } from '../src/lib/raceContentChangedAt.mjs';
import {
  loadRacesByDomain,
  loadSitemapContext,
  raceDomainForRoute,
  readPublishedRoutePaths,
  sitemapGroupsForMarket,
} from './lib/sitemap-plan.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

function pathnameOf(url) {
  const value = new URL(url, 'https://placeholder.invalid');
  const pathName = value.pathname || '/';
  if (pathName.endsWith('.xml')) return pathName;
  return pathName.endsWith('/') ? pathName : `${pathName}/`;
}

function htmlPathForRoute(distDir, routePath) {
  if (routePath === '/') return path.join(distDir, 'index.html');
  const relative = routePath.replace(/^\//, '').replace(/\/$/, '');
  const asIndex = path.join(distDir, relative, 'index.html');
  if (fs.existsSync(asIndex)) return asIndex;
  const asFile = path.join(distDir, `${relative}.html`);
  if (fs.existsSync(asFile)) return asFile;
  return null;
}

function canonicalPath(html) {
  const tag = html.match(/<link\b[^>]*rel="canonical"[^>]*>/i)?.[0];
  if (!tag) return null;
  const href = /href="([^"]+)"/i.exec(tag)?.[1];
  return href ? pathnameOf(href) : null;
}

function lastmodByPath(distDir) {
  const lastmods = new Map();
  const indexXml = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf8');
  const files = indexXml.includes('<sitemapindex')
    ? [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => pathnameOf(match[1]).split('/').pop())
    : ['sitemap.xml'];
  for (const fileName of files) {
    const filePath = path.join(distDir, fileName);
    if (!fs.existsSync(filePath)) continue;
    const xml = fs.readFileSync(filePath, 'utf8');
    for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = /<loc>([^<]+)<\/loc>/.exec(block[1])?.[1];
      if (!loc) continue;
      const lastmod = /<lastmod>([^<]+)<\/lastmod>/.exec(block[1])?.[1] ?? null;
      lastmods.set(pathnameOf(loc), lastmod);
    }
  }
  return lastmods;
}

/**
 * @returns {string[]} failure messages
 */
export function auditSitemapDist({
  distDir,
  racesByDomain,
  context,
  redirectMatchers = [],
  today = todayIsoUtc(),
  sitemapGroups,
}) {
  const failures = [];
  const indexPath = path.join(distDir, 'sitemap.xml');
  if (!fs.existsSync(indexPath)) {
    return [`Missing ${indexPath}`];
  }
  const indexXml = fs.readFileSync(indexPath, 'utf8');
  if (!indexXml.includes('<sitemapindex')) {
    failures.push('sitemap.xml is not a sitemap index');
  }
  const childNames = [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => pathnameOf(match[1]).split('/').pop());
  if (!sitemapGroups?.length) {
    failures.push('auditSitemapDist requires sitemapGroups');
    return failures;
  }
  const raceCatalogEmpty = racesByDomain.size === 0;
  for (const [, file] of sitemapGroups) {
    if (!childNames.includes(file)) {
      if (file === 'sitemap-races.xml' && raceCatalogEmpty) continue;
      failures.push(`sitemap index is missing ${file}`);
      continue;
    }
    if (!fs.existsSync(path.join(distDir, file))) failures.push(`missing child sitemap ${file}`);
  }

  const robots = fs.existsSync(path.join(distDir, 'robots.txt'))
    ? fs.readFileSync(path.join(distDir, 'robots.txt'), 'utf8')
    : '';
  if (!/Sitemap:\s+\S+\/sitemap\.xml\s*$/m.test(robots)) {
    failures.push('robots.txt does not point at /sitemap.xml');
  }

  const routePaths = readPublishedRoutePaths(distDir);
  const lastmods = lastmodByPath(distDir);
  if (!routePaths.includes(context.nativeAddRacePath)) {
    failures.push(`native add-race URL ${context.nativeAddRacePath} is not in the sitemap`);
  }

  let raceUrls = 0;
  let raceWithLastmod = 0;
  const raceLastmodDays = new Map();
  for (const routePath of routePaths) {
    if (isRedirectSource(routePath, redirectMatchers)) {
      failures.push(`${routePath} is a redirect source`);
    }
    const domain = raceDomainForRoute(routePath, context);
    const race = domain ? racesByDomain.get(domain) : null;
    if (race && racePageIsPast(race, today)) {
      failures.push(`${routePath} is a past-dated race`);
    }
    const htmlPath = htmlPathForRoute(distDir, routePath);
    if (!htmlPath) {
      failures.push(`${routePath} has no built HTML file`);
      if (!domain) continue;
    } else {
      const html = fs.readFileSync(htmlPath, 'utf8');
      if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) {
        failures.push(`${routePath} is noindex`);
      }
      const canonical = canonicalPath(html);
      if (canonical && canonical !== routePath) {
        failures.push(`${routePath} canonicalizes to ${canonical}`);
      }
    }
    if (!domain) continue;
    raceUrls += 1;
    const lastmod = lastmods.get(routePath) ?? null;
    if (lastmod) {
      raceWithLastmod += 1;
      raceLastmodDays.set(lastmod, (raceLastmodDays.get(lastmod) ?? 0) + 1);
      if (lastmod > today) failures.push(`${routePath} lastmod ${lastmod} is in the future`);
    }
  }

  if (raceUrls === 0 && !raceCatalogEmpty) {
    failures.push('sitemap has no race URLs');
  } else if (raceUrls > 0 && raceWithLastmod / raceUrls < 0.9) {
    failures.push(`race lastmod coverage ${raceWithLastmod}/${raceUrls} is under 90%`);
  }
  const todayCount = raceLastmodDays.get(today) ?? 0;
  if (raceUrls >= 20 && todayCount / raceUrls >= 0.9) {
    failures.push(`race lastmod is ${today} on ${todayCount}/${raceUrls} URLs; that is a build stamp, not a content change`);
  }

  return failures;
}

function main() {
  const distDir = path.join(root, 'dist');
  const countryCode = getActiveMarketCode();
  const countriesRoot = resolveCountriesRoot(root);
  const context = loadSitemapContext(countriesRoot, countryCode);
  const racesByDomain = loadRacesByDomain({
    countriesRoot,
    countryCode,
    snapshotDir: process.env.RACE_LIST_BUILD_SNAPSHOT_DIR?.trim() || '',
  });
  const vercelPath = path.join(root, 'vercel.json');
  const redirectMatchers = fs.existsSync(vercelPath)
    ? compileRedirectMatchers(JSON.parse(fs.readFileSync(vercelPath, 'utf8')))
    : [];
  const sitemapGroups = sitemapGroupsForMarket(countriesRoot, countryCode);
  const failures = auditSitemapDist({ distDir, racesByDomain, context, redirectMatchers, sitemapGroups });
  const routeCount = fs.existsSync(path.join(distDir, 'sitemap.xml')) ? readPublishedRoutePaths(distDir).length : 0;
  console.log(
    `Sitemap check: ${routeCount} URLs, native add-race ${context.nativeAddRacePath}, ${failures.length} failures.`,
  );
  for (const failure of failures) console.error(`  ${failure}`);
  if (failures.length > 0) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
