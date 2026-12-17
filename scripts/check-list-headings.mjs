#!/usr/bin/env node
// Fail the build when indexable calendar/list pages share a title or H1,
// or when a list title is longer than 70 characters.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { collapseHeadingSpaces, findRaceListH2SpacingProblems } from './lib/race-list-h2-spacing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const HARD_MAX = 70;

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function decode(value) {
  return clean(
    String(value)
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_, digits) => String.fromCodePoint(Number(digits))),
  );
}

export function extractListHeading(html) {
  const source = String(html ?? '');
  const robots = /<meta\b[^>]*name=["']robots["'][^>]*>/i.exec(source)?.[0] ?? '';
  const listMeta = /<meta\b[^>]*name=["']list-page["'][^>]*>/i.exec(source)?.[0] ?? '';
  const title = decode(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1] ?? '');
  const h1 = decode(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(source)?.[1] ?? '');
  const h2Match =
    /<h2\b[^>]*id=["']race-cards-subtitle["'][^>]*>([\s\S]*?)<\/h2>/i.exec(source) ??
    /<h2\b[^>]*class=["'][^"']*phone-min-height-51rem[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i.exec(source);
  const h2 = collapseHeadingSpaces(decode(h2Match?.[1] ?? ''));
  return {
    noindex: /noindex/i.test(robots),
    listPage: /content=["']1["']/i.test(listMeta),
    title,
    h1,
    h2,
  };
}

function pageName(countriesRoot, countryCode, file) {
  const full = path.join(countriesRoot, countryCode, file);
  if (!fs.existsSync(full)) return '';
  const doc = yaml.load(fs.readFileSync(full, 'utf8'));
  return clean(doc?.page_name);
}

export function findListHeadingProblems(pages, { brands = [], hardMax = HARD_MAX } = {}) {
  const indexable = pages.filter((page) => !page.noindex);
  const lists = indexable.filter((page) => page.listPage);
  const problems = [];
  const titles = new Map();
  const h1s = new Map();
  const otherTitles = new Map();
  const otherH1s = new Map();

  for (const page of indexable) {
    if (page.listPage) continue;
    const title = clean(page.title);
    const h1 = clean(page.h1);
    if (title && !otherTitles.has(title)) otherTitles.set(title, page.path);
    if (h1 && !otherH1s.has(h1)) otherH1s.set(h1, page.path);
  }

  const headingSpace = (value) => findRaceListH2SpacingProblems(String(value ?? ''));

  for (const page of lists) {
    const title = clean(page.title);
    const h1 = clean(page.h1);
    const h2 = clean(page.h2);
    const where = page.path;
    if (!title) problems.push({ path: where, reason: 'missing-title', detail: '' });
    if (!h1) problems.push({ path: where, reason: 'missing-h1', detail: '' });
    if (title.length > hardMax) problems.push({ path: where, reason: 'title-length', detail: `${title.length}: ${title}` });
    if (title && !/\b20\d{2}\b/.test(title)) problems.push({ path: where, reason: 'missing-year', detail: title });
    if (title && h1 && title === h1) problems.push({ path: where, reason: 'title-matches-h1', detail: title });
    if (/—/.test(title) || /—/.test(h1)) problems.push({ path: where, reason: 'missing-locative', detail: title || h1 });
    if (headingSpace(h1).includes('double-space')) {
      problems.push({ path: where, reason: 'h1-spacing', detail: h1 });
    }
    if (h2) {
      for (const reason of headingSpace(h2)) {
        problems.push({ path: where, reason: `h2-${reason}`, detail: h2 });
      }
    }
    for (const brand of brands.map(clean).filter((brand) => brand.length >= 3)) {
      if (h1.includes(brand)) problems.push({ path: where, reason: 'brand-in-h1', detail: h1 });
      if (title.startsWith(brand)) problems.push({ path: where, reason: 'brand-first', detail: title });
    }
    if (title) {
      const seen = titles.get(title) ?? [];
      seen.push(where);
      titles.set(title, seen);
    }
    if (h1) {
      const seen = h1s.get(h1) ?? [];
      seen.push(where);
      h1s.set(h1, seen);
    }
    const otherTitle = title ? otherTitles.get(title) : '';
    if (otherTitle) problems.push({ path: where, reason: 'duplicate-title', detail: `${title} (${otherTitle})` });
    const otherH1 = h1 ? otherH1s.get(h1) : '';
    if (otherH1) problems.push({ path: where, reason: 'duplicate-h1', detail: `${h1} (${otherH1})` });
  }

  for (const [title, paths] of titles) {
    if (paths.length < 2) continue;
    for (const where of paths) problems.push({ path: where, reason: 'duplicate-title', detail: title });
  }
  for (const [h1, paths] of h1s) {
    if (paths.length < 2) continue;
    for (const where of paths) problems.push({ path: where, reason: 'duplicate-h1', detail: h1 });
  }
  return problems;
}

function walkHtml(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, out);
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function main() {
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(dist)) {
    console.error('list headings: dist/ is missing. Run after astro build.');
    process.exit(1);
  }
  const countryCode = getActiveMarketCode();
  const countriesRoot = resolveCountriesRoot(root);
  const brands = [pageName(countriesRoot, countryCode, 'index.yaml'), pageName(countriesRoot, countryCode, 'merged_index_int.yaml')];
  const pages = walkHtml(dist).map((file) => {
    const html = fs.readFileSync(file, 'utf8');
    const extracted = extractListHeading(html);
    const relative = `/${path.relative(dist, file).split(path.sep).join('/')}`;
    const pagePath = relative.endsWith('/index.html')
      ? `/${relative.slice(1, -'index.html'.length)}`
      : relative;
    return { path: pagePath.replace(/\/{2,}/g, '/'), ...extracted };
  });
  const lists = pages.filter((page) => page.listPage && !page.noindex);
  const problems = findListHeadingProblems(pages, { brands });
  const longest = lists.reduce((best, page) => (page.title.length > best ? page.title.length : best), 0);
  if (problems.length === 0) {
    console.log(`list headings ${countryCode}: ${lists.length} indexable list pages, longest ${longest}, 0 problems`);
    return;
  }
  console.error(`list headings ${countryCode}: ${problems.length} problems across ${lists.length} list pages`);
  for (const problem of problems) {
    console.error(`  ${problem.reason} ${problem.path} ${problem.detail}`);
  }
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
