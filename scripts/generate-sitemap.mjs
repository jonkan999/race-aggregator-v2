#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { hasEnglishLocaleMirror } from '../src/lib/marketLocale.shared.mjs';
import { compileRedirectMatchers, isRedirectSource } from './lib/redirect-match.mjs';
import {
  buildSitemapIndexXml,
  buildUrlsetXml,
  groupSitemapEntries,
  sitemapGroupsForMarket,
  loadRacesByDomain,
  loadSitemapContext,
  newestLastmod,
  planSitemapEntries,
  raceDomainForRoute,
} from './lib/sitemap-plan.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const countriesDir = resolveCountriesRoot(root);

function listConfiguredCountries() {
  if (!fs.existsSync(countriesDir)) return [];
  return fs
    .readdirSync(countriesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((code) => fs.existsSync(path.join(countriesDir, code, 'index.yaml')));
}

function loadDefaultBaseUrl() {
  const indexPath = path.join(countriesDir, getActiveMarketCode(), 'index.yaml');
  const raw = fs.readFileSync(indexPath, 'utf8');
  const doc = yaml.load(raw);
  if (!doc || typeof doc !== 'object' || typeof doc.base_url !== 'string') {
    throw new Error(`Missing base_url in ${indexPath}`);
  }
  return toServingBaseUrl(doc.base_url);
}

// Every production apex 308-redirects to www, so canonical URLs use the www host.
export function toServingBaseUrl(value) {
  const url = new URL(String(value).trim());
  if (!url.hostname.startsWith('www.') && url.hostname.split('.').length === 2) {
    url.hostname = `www.${url.hostname}`;
  }
  return `${url.protocol}//${url.host}`;
}

function loadRedirectMatchers() {
  const vercelPath = path.join(root, 'vercel.json');
  if (!fs.existsSync(vercelPath)) return [];
  return compileRedirectMatchers(JSON.parse(fs.readFileSync(vercelPath, 'utf8')));
}

export function isNoindexHtmlSource(html) {
  return /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html);
}

/** `<meta property="og:updated_time">` on race pages -> `YYYY-MM-DD`. */
export function extractLastmod(html) {
  const match = html.match(/<meta\s+property="og:updated_time"\s+content="([^"]+)"/i);
  if (!match) return null;
  const date = new Date(match[1]);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function walkHtmlFiles(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkHtmlFiles(fullPath, files);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.html')) {
      files.push(fullPath);
    }
  }
  return files;
}

function toRoutePath(relativeHtmlPath) {
  const normalized = relativeHtmlPath.split(path.sep).join('/');
  if (normalized === 'index.html') return '/';
  if (normalized.endsWith('/index.html')) {
    return `/${normalized.slice(0, -'index.html'.length)}`;
  }
  return `/${normalized.slice(0, -'.html'.length)}`;
}

function foldPath(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '');
}

function shouldIncludeRoute(routePath, configuredCountries) {
  if (routePath === '/404' || routePath === '/404/') return false;
  if (routePath.startsWith('/_astro/')) return false;
  if (routePath.startsWith('/auth/') || routePath.startsWith('/en/auth/')) return false;

  const firstSegment = routePath.split('/').filter(Boolean)[0] ?? '';
  if (configuredCountries.has(firstSegment)) return false;

  return true;
}

function preferAsciiCanonical(urls) {
  const chosen = new Map();
  for (const url of urls) {
    const key = foldPath(url);
    const existing = chosen.get(key);
    if (!existing) {
      chosen.set(key, url);
      continue;
    }
    const urlIsAscii = url === foldPath(url);
    const existingIsAscii = existing === foldPath(existing);
    if (urlIsAscii && !existingIsAscii) chosen.set(key, url);
  }
  return [...chosen.values()];
}

function collectIndexablePaths(redirectMatchers) {
  const configuredCountries = new Set(listConfiguredCountries());
  const paths = [];
  const seen = new Set();
  let skippedRedirectSources = 0;
  for (const filePath of walkHtmlFiles(distDir)) {
    const routePath = toRoutePath(path.relative(distDir, filePath));
    if (!shouldIncludeRoute(routePath, configuredCountries)) continue;
    const html = fs.readFileSync(filePath, 'utf8');
    if (isNoindexHtmlSource(html)) continue;
    if (isRedirectSource(routePath, redirectMatchers)) {
      skippedRedirectSources += 1;
      continue;
    }
    if (seen.has(routePath)) continue;
    seen.add(routePath);
    paths.push(routePath);
  }
  return { paths: preferAsciiCanonical(paths), skippedRedirectSources };
}

function main() {
  if (!fs.existsSync(distDir)) {
    throw new Error(`Missing dist directory: ${distDir}`);
  }

  const countryCode = getActiveMarketCode();
  const baseUrl = loadDefaultBaseUrl();
  const context = loadSitemapContext(countriesDir, countryCode);
  const racesByDomain = loadRacesByDomain({
    countriesRoot: countriesDir,
    countryCode,
    snapshotDir: process.env.RACE_LIST_BUILD_SNAPSHOT_DIR?.trim() || '',
  });
  const { paths, skippedRedirectSources } = collectIndexablePaths(loadRedirectMatchers());
  const { entries, skippedPast } = planSitemapEntries({
    paths,
    racesByDomain,
    context,
    baseUrl,
  });
  const sitemapGroups = sitemapGroupsForMarket(countriesDir, countryCode);
  const grouped = groupSitemapEntries(entries, sitemapGroups);
  const children = [];
  for (const [group, file] of sitemapGroups) {
    const groupEntries = grouped.get(group) ?? [];
    if (groupEntries.length === 0) continue;
    fs.writeFileSync(path.join(distDir, file), buildUrlsetXml(groupEntries), 'utf8');
    children.push({ file, lastmod: newestLastmod(groupEntries) });
  }
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), buildSitemapIndexXml(baseUrl, children), 'utf8');

  const raceEntries = entries.filter((entry) => raceDomainForRoute(entry.routePath, context));
  const raceWithLastmod = raceEntries.filter((entry) => entry.lastmod).length;
  console.log(
    `Wrote sitemap index with ${children.map((child) => child.file).join(', ')} ` +
      `(${entries.length} URLs, ${skippedPast} past races omitted, ${skippedRedirectSources} redirect sources skipped). ` +
      `Race lastmod ${raceWithLastmod}/${raceEntries.length}.`,
  );
  for (const [group, file] of sitemapGroups) {
    const count = grouped.get(group)?.length ?? 0;
    if (count > 0) console.log(`  ${file}: ${count}`);
  }

  const robots = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /auth/',
    ...(hasEnglishLocaleMirror(countriesDir, countryCode) ? ['Disallow: /en/auth/'] : []),
    '',
    '# sitemap.xml is the index of race, calendar, English, and static sitemaps.',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    '',
  ];
  fs.writeFileSync(path.join(distDir, 'robots.txt'), robots.join('\n'), 'utf8');
  console.log('Wrote dist/robots.txt');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
