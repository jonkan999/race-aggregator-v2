#!/usr/bin/env node
// Fail the build when a sitemap calendar page's hreflang pair is not reciprocal.
// Run after generate-sitemap.mjs. Import with node --experimental-strip-types.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { compileRedirectMatchers, isRedirectSource } from './lib/redirect-match.mjs';
import { slugify } from '../src/lib/slugify.ts';
import { readPublishedRoutePaths } from './lib/sitemap-plan.mjs';
import { hasEnglishLocaleMirror } from '../src/lib/marketLocale.shared.mjs';
import { hreflangTagFromLanguageCode } from '../src/lib/seoMeta.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

export function pathnameOf(url) {
  const value = new URL(url, 'https://placeholder.invalid');
  let pathname = value.pathname || '/';
  if (!pathname.endsWith('/')) pathname = `${pathname}/`;
  return pathname;
}

export function extractHeadLinks(html) {
  const hreflang = {};
  let canonical = '';
  for (const tag of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const source = tag[0];
    const rel = /\brel="([^"]*)"/i.exec(source)?.[1] ?? '';
    const href = /\bhref="([^"]*)"/i.exec(source)?.[1];
    if (!href) continue;
    const rels = rel.split(/\s+/);
    if (rels.includes('canonical')) canonical = href;
    if (rels.includes('alternate')) {
      const lang = /\bhreflang="([^"]*)"/i.exec(source)?.[1];
      if (lang) hreflang[lang] = href;
    }
  }
  return { canonical, hreflang };
}

function isCalendarPath(pathname, nativeListPath, englishListPath) {
  return (
    pathname === nativeListPath ||
    pathname.startsWith(nativeListPath) ||
    pathname === englishListPath ||
    pathname.startsWith(englishListPath)
  );
}

/**
 * @param {{
 *   nativeListPath: string,
 *   englishListPath: string,
 *   expectedNativeLang: string,
 *   pages: Array<{ path: string, canonical: string, hreflang: Record<string, string> }>,
 *   isRedirect?: (pathname: string) => boolean,
 * }} args
 * @returns {string[]}
 */
export function auditCalendarHreflang({
  nativeListPath,
  englishListPath,
  expectedNativeLang,
  pages,
  isRedirect = () => false,
}) {
  const byPath = new Map(pages.map((page) => [page.path, page]));
  const mismatches = [];

  for (const page of pages) {
    if (!isCalendarPath(page.path, nativeListPath, englishListPath)) continue;

    const langs = page.hreflang ?? {};
    const nativeLang = Object.keys(langs).find((lang) => lang !== 'en' && lang !== 'x-default');
    const enHref = langs.en;
    const nativeHref = nativeLang ? langs[nativeLang] : undefined;
    const isNativePage = page.path === nativeListPath || page.path.startsWith(nativeListPath);

    if (nativeLang && nativeLang !== expectedNativeLang) {
      mismatches.push(`${page.path} uses hreflang="${nativeLang}" but the market language is "${expectedNativeLang}"`);
    }

    if (
      isNativePage &&
      page.path !== nativeListPath &&
      enHref &&
      pathnameOf(enHref) === englishListPath
    ) {
      mismatches.push(`${page.path} points hreflang="en" at the English calendar root`);
    }

    const isCalendarRoot =
      page.path === nativeListPath ||
      page.path === englishListPath ||
      page.path === '/neighbors/' ||
      page.path.startsWith('/en/neighbors/');
    if (!nativeLang) {
      if (!isCalendarRoot && page.path.startsWith(englishListPath)) {
        mismatches.push(`${page.path} has no native hreflang language code`);
      }
      continue;
    }
    if (!isCalendarRoot && (!enHref || !nativeHref)) {
      mismatches.push(
        `${page.path} is indexable but missing a reciprocal hreflang pair (en=${enHref ? 'yes' : 'no'}, native=${nativeHref ? 'yes' : 'no'})`,
      );
      continue;
    }
    if (!enHref || !nativeHref) continue;

    if (langs['x-default'] && pathnameOf(langs['x-default']) !== pathnameOf(nativeHref)) {
      mismatches.push(`${page.path} x-default is not the native URL`);
    }

    if (page.canonical && pathnameOf(page.canonical) !== page.path) {
      mismatches.push(`${page.path} canonical is ${pathnameOf(page.canonical)}`);
    }

    const selfIsNative = pathnameOf(nativeHref) === page.path;
    const selfIsEnglish = pathnameOf(enHref) === page.path;
    if (!selfIsNative && !selfIsEnglish) {
      mismatches.push(`${page.path} does not list itself in hreflang`);
      continue;
    }

    const otherHref = selfIsNative ? enHref : nativeHref;
    const otherPath = pathnameOf(otherHref);
    if (isRedirect(otherPath)) {
      mismatches.push(`${page.path} hreflang target ${otherPath} is a redirect`);
    }

    const other = byPath.get(otherPath);
    if (!other) {
      mismatches.push(`${page.path} hreflang target ${otherPath} is not in the sitemap`);
      continue;
    }

    const back = selfIsNative ? other.hreflang?.[nativeLang] : other.hreflang?.en;
    if (!back || pathnameOf(back) !== page.path) {
      mismatches.push(
        `${page.path} → ${otherPath} is not returned (other page points at ${back ? pathnameOf(back) : 'nothing'})`,
      );
    }
  }

  return mismatches;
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

function sitemapIndexChildFiles(sitemapXml) {
  if (!String(sitemapXml).includes('<sitemapindex')) return ['sitemap.xml'];
  return [...String(sitemapXml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
    pathnameOf(match[1]).split('/').filter(Boolean).pop(),
  );
}

function calendarPathsFromSitemaps(distDir) {
  const indexXml = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf8');
  const paths = new Set();
  for (const fileName of sitemapIndexChildFiles(indexXml)) {
    const filePath = path.join(distDir, fileName);
    if (!fs.existsSync(filePath)) continue;
    const xml = fs.readFileSync(filePath, 'utf8');
    for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      paths.add(pathnameOf(match[1]));
    }
  }
  return paths;
}

function raceListSlug(content, countryCode) {
  const primaryLabel = String(content?.navigation?.['race-list'] ?? '').trim();
  const fallbackLabel = String(content?.race_list_name ?? content?.page_name ?? '').trim();
  return slugify(primaryLabel, countryCode) || slugify(fallbackLabel, countryCode) || 'race-calendar';
}

function loadMarketYaml(country, fileName) {
  const filePath = path.join(resolveCountriesRoot(root), country, fileName);
  return yaml.load(fs.readFileSync(filePath, 'utf8'));
}

function main() {
  const distDir = path.join(root, 'dist');
  const sitemapPath = path.join(distDir, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) {
    throw new Error(`Missing ${sitemapPath}. Run the market build first.`);
  }

  const country = getActiveMarketCode();
  const countriesRoot = resolveCountriesRoot(root);
  const nativeContent = loadMarketYaml(country, 'index.yaml');
  const nativeListPath = `/${raceListSlug(nativeContent, country)}/`;
  const englishMirror = hasEnglishLocaleMirror(countriesRoot, country);
  const englishListPath = englishMirror
    ? `/en/${raceListSlug(loadMarketYaml(country, 'merged_index_int.yaml'), country)}/`
    : `${nativeListPath}__no_en_mirror__`;
  const expectedNativeLang = hreflangTagFromLanguageCode(
    String(nativeContent.country_language_code ?? country).trim() || country,
  );

  const vercelPath = path.join(root, 'vercel.json');
  const redirectMatchers = fs.existsSync(vercelPath)
    ? compileRedirectMatchers(JSON.parse(fs.readFileSync(vercelPath, 'utf8')))
    : [];

  const pages = [];
  const sitemapRoutePaths = calendarPathsFromSitemaps(distDir);

  for (const routePath of sitemapRoutePaths) {
    if (!isCalendarPath(routePath, nativeListPath, englishListPath)) continue;
    if (isRedirectSource(routePath, redirectMatchers)) continue;
    const htmlPath = htmlPathForRoute(distDir, routePath);
    if (!htmlPath) {
      pages.push({ path: routePath, canonical: '', hreflang: {} });
      continue;
    }
    const extracted = extractHeadLinks(fs.readFileSync(htmlPath, 'utf8'));
    pages.push({ path: routePath, canonical: extracted.canonical, hreflang: extracted.hreflang });
  }

  let mismatches = auditCalendarHreflang({
    nativeListPath,
    englishListPath,
    expectedNativeLang,
    pages,
    isRedirect: (pathname) => isRedirectSource(pathname, redirectMatchers),
  });
  if (!englishMirror) {
    mismatches = mismatches.filter(
      (line) =>
        !line.includes('missing a reciprocal hreflang pair') &&
        !line.includes('has no native hreflang') &&
        !line.includes('points hreflang="en"'),
    );
    for (const page of pages) {
      if (!isCalendarPath(page.path, nativeListPath, englishListPath)) continue;
      const langs = page.hreflang ?? {};
      if (langs.en) mismatches.push(`${page.path} must not emit hreflang="en" on a native-English market`);
      if (!langs[expectedNativeLang]) {
        mismatches.push(`${page.path} missing hreflang="${expectedNativeLang}"`);
      }
      if (!langs['x-default']) {
        mismatches.push(`${page.path} missing hreflang="x-default"`);
      }
    }
  }

  console.log(
    `Calendar hreflang: checked ${pages.length} sitemap URLs under ${nativeListPath} and ${englishListPath}, ${mismatches.length} mismatches.`,
  );
  for (const mismatch of mismatches) console.error(`  ${mismatch}`);
  if (mismatches.length > 0) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
