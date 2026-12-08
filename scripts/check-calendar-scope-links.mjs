/**
 * Fail the build when a calendar page does not link every race in its scope.
 *
 * The page writes a manifest while rendering. This script reloads that scope
 * from the same build snapshot and requires each race id's href to appear on
 * a visible <a>.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { missingScopeRaceLinks } from '../src/lib/calendarScopeLinks.js';
import {
  calendarScopeManifestDir,
  distHtmlForPathname,
  normalizeCalendarPathname,
} from '../src/lib/calendarScopeManifest.js';
import { loadIndexYaml } from '../src/lib/content';
import {
  buildCalendarScopeIndex,
  linksForScopeRows,
  loadCalendarScopeRows,
} from '../src/lib/calendarScopeRows.js';
import { extractRaceAnchors } from '../src/lib/calendarScopeLinks.js';

function sameIdSet(left, right) {
  if (left.length !== right.length) return false;
  const rightIds = new Set(right);
  return left.every((id) => rightIds.has(id));
}

function readManifests(dir) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return names
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8')))
    .sort((left, right) => String(left.pathname).localeCompare(String(right.pathname)));
}

function walkHtml(dir, out) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, out);
    else if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
}

export async function checkCalendarScopeLinks(distDir, manifestDir = calendarScopeManifestDir()) {
  const manifests = readManifests(manifestDir);
  const failures = [];
  const checked = [];

  if (manifests.length === 0) {
    failures.push(`No calendar scope manifests in ${manifestDir}`);
  }

  const seenPathnames = new Set();
  for (const manifest of manifests) {
    const pathname = String(manifest.pathname ?? '');
    seenPathnames.add(pathname);
    const htmlPath = distHtmlForPathname(distDir, pathname);
    let html = '';
    try {
      html = readFileSync(htmlPath, 'utf8');
    } catch {
      failures.push(`${pathname}: HTML not found at ${htmlPath}`);
      continue;
    }

    const index = await buildCalendarScopeIndex(manifest);
    const expectedIds = index.rows.map((row) => row.domain_name);
    const manifestIds = Array.isArray(manifest.raceIds) ? manifest.raceIds : [];
    if (!sameIdSet(expectedIds, manifestIds)) {
      failures.push(
        `${pathname}: manifest lists ${manifestIds.length} races, index plan has ${expectedIds.length}`,
      );
    }
    if (index.broad && expectedIds.length > 150) {
      failures.push(`${pathname}: broad scope lists ${expectedIds.length} races, cap is 150`);
    }

    const content = loadIndexYaml(manifest.countryCode, manifest.locale === 'en' ? 'en' : 'native');
    const expectedLinks = linksForScopeRows(index.rows, {
      countryCode: manifest.countryCode,
      locale: manifest.locale,
      content,
    });
    const missing = missingScopeRaceLinks(expectedLinks, html);
    const anchors = extractRaceAnchors(html);
    const hrefs = new Set(anchors.map((anchor) => anchor.href));
    const missingChildren = index.childLinks.filter((link) => !hrefs.has(link.href));
    if ((expectedLinks.length > 0 || index.childLinks.length > 0) && !html.includes('race-scope-index')) {
      failures.push(`${pathname}: missing visible race-scope-index section`);
    }
    if (!html.includes('content-visibility:auto') && !html.includes('content-visibility: auto')) {
      failures.push(`${pathname}: race index is missing content-visibility`);
    }
    if (missing.length > 0) {
      const sample = missing.slice(0, 8).join(', ');
      failures.push(`${pathname}: ${missing.length} race link(s) missing (${sample})`);
    }
    if (missingChildren.length > 0) {
      failures.push(`${pathname}: ${missingChildren.length} child scope link(s) missing (${missingChildren[0].href})`);
    }
    checked.push({
      pathname,
      races: expectedLinks.length,
      missing: missing.length,
      bytes: statSync(htmlPath).size,
    });
  }

  const fullIds = new Set();
  const linkedIds = new Set();
  for (const manifest of manifests) {
    if (manifest.locale !== 'native') continue;
    const scopeRows = await loadCalendarScopeRows(manifest);
    for (const row of scopeRows) fullIds.add(row.domain_name);
    for (const id of manifest.raceIds ?? []) linkedIds.add(id);
  }
  const uncovered = [...fullIds].filter((id) => !linkedIds.has(id));
  if (uncovered.length > 0) {
    failures.push(
      `${uncovered.length} published race(s) are not linked from any native calendar scope (${uncovered.slice(0, 8).join(', ')})`,
    );
  }

  const htmlFiles = [];
  walkHtml(distDir, htmlFiles);
  for (const file of htmlFiles) {
    const html = readFileSync(file, 'utf8');
    if (!html.includes('RaceListPageIsland')) continue;
    const relative = path.relative(distDir, file);
    const pathname = normalizeCalendarPathname(
      relative === 'index.html' ? '/' : `/${relative.replace(/\/index\.html$/, '')}`,
    );
    if (!seenPathnames.has(pathname)) {
      failures.push(`${pathname}: calendar island has no scope-link manifest`);
    }
  }

  return { failures, checked, manifestDir, distDir };
}

export function reportCalendarScopeLinks(result) {
  const races = result.checked.reduce((sum, entry) => sum + entry.races, 0);
  console.log(
    `Calendar scope links: ${result.checked.length} scope(s), ${races} race link(s), fail if any scope id is missing from <a href>`,
  );
  const largest = [...result.checked].sort((left, right) => right.bytes - left.bytes).slice(0, 8);
  for (const entry of largest) {
    const mb = (entry.bytes / 1_000_000).toFixed(2);
    console.log(`  ${mb.padStart(6)} MB  ${String(entry.races).padStart(5)} races  ${entry.pathname}`);
  }
  if (result.failures.length > 0) {
    console.error(`Calendar scope links failed (${result.failures.length}):`);
    for (const failure of result.failures) console.error(`  ${failure}`);
  }
  return result;
}

function isCli() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  return import.meta.url === pathToFileURL(invoked).href;
}

if (isCli()) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const distDir = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
  try {
    statSync(distDir);
  } catch {
    console.error(`Calendar scope links: dist directory not found at ${distDir}`);
    process.exit(1);
  }
  const result = await checkCalendarScopeLinks(distDir);
  reportCalendarScopeLinks(result);
  if (result.failures.length > 0) process.exit(1);
}
