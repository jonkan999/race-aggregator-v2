#!/usr/bin/env node
/**
 * Fail when a redirect source would hop through another managed 308 instead of
 * pointing at the final destination (bad for SEO and redirect budgets).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  redirectDestinationMap,
  normalizeCalendarPath,
} from './lib/duplicate-race-lists.mjs';
import { filterConfigsForMarket, loadRedirectConfigs } from './merge-vercel-redirects.mjs';
import { getActiveMarketCode } from './lib/market-config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function redirectDestinationPath(destination) {
  let base = String(destination ?? '');
  const pathStar = '/:path*';
  if (base.endsWith(pathStar)) base = base.slice(0, -pathStar.length);
  return normalizeCalendarPath(base);
}

export function findMultiHopRedirectSources(redirects) {
  const map = redirectDestinationMap(redirects);
  const problems = [];
  for (const redirect of redirects) {
    const source = normalizeCalendarPath(
      String(redirect.source ?? '')
        .replace(/:path\*$/, '')
        .replace(/:domain$/, ''),
    );
    if (!source || source.includes(':')) continue;
    const direct = map.get(source);
    const dest = redirectDestinationPath(redirect.destination);
    if (!direct || !dest) continue;
    if (direct !== dest) {
      problems.push({ source, configured: dest, resolvesTo: direct });
    }
  }
  return problems;
}

function main() {
  const market = getActiveMarketCode();
  const marketRedirects = filterConfigsForMarket(
    loadRedirectConfigs(path.join(repoRoot, 'config', 'redirects')),
    market,
  ).flatMap((config) => config.redirects);
  const problems = findMultiHopRedirectSources(marketRedirects);
  if (problems.length === 0) {
    console.log(`redirect chains (${market}): no multi-hop sources`);
    return;
  }
  console.error(`redirect chains (${market}): ${problems.length} source(s) should point at the final URL:`);
  for (const problem of problems) {
    console.error(`  ${problem.source}  configured ${problem.configured}  resolves ${problem.resolvesTo}`);
  }
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}