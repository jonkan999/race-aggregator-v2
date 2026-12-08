// Slugs whose race page is retired by the hand-maintained
// config/redirects/<cc>-unpublished.json (308 to a city calendar or the calendar root).
// The Supabase seed uses this so a retired race is never (re)published, even when a stale
// master_data copy of the market or of a neighbour market still carries the row.
import fs from 'node:fs';
import path from 'node:path';

const PATH_STAR = '/:path*';

/**
 * @param {string} repoRoot race-aggregator-v2 root
 * @param {string} country market code whose <cc>-unpublished.json is read
 * @returns {Set<string>} retired slugs for this market
 */
export function loadUnpublishedSlugs(repoRoot, country) {
  const file = path.join(repoRoot, 'config', 'redirects', `${country}-unpublished.json`);
  const slugs = new Set();
  if (!fs.existsSync(file)) return slugs;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return slugs;
  }
  for (const redirect of parsed?.redirects ?? []) {
    const source = String(redirect?.source ?? '');
    if (!source.endsWith(PATH_STAR)) continue;
    const parts = source.slice(0, -PATH_STAR.length).split('/').filter(Boolean);
    const slug = parts.at(-1);
    // Grouped sources (/folder/:slug(a|b)/:path*) are only produced at deploy time; the
    // hand-maintained files list one slug per entry. Skip anything that is not a plain slug.
    if (slug && /^[A-Za-z0-9_-]+$/.test(slug)) slugs.add(slug);
  }
  return slugs;
}
