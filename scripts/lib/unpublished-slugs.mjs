// Slugs whose race page is retired by the hand-maintained
// config/redirects/<cc>-unpublished.json (308 to a city calendar or the calendar root).
// The Supabase seed uses this so a retired race is never (re)published, even when a stale
// master_data copy of the market or of a neighbour market still carries the row.
import fs from 'node:fs';
import path from 'node:path';

const PATH_STAR = '/:path*';

// Recurring stage series kept listed (Aggregatory decision 2026-12-08). Neighbour-market copies
// of these races have no page of their own, so <cc>-unpublished.json 308s those URLs to the
// neighbour's calendar root (never 404). That redirect does not retire the race: the seed must
// not set published=false on these slugs. Keep in sync with race-collector-v2
// data/shared/stage_series.yaml / _STAGE_SERIES_BUILTIN in pipeline/estimation/one_off_editions.py.
const KEPT_STAGE_SERIES = [/^kresowe_trail_\d+$/, /^grand_prix_biskupca_[234]$/, /^team_macody_kvalomilen_4_lop$/, /^serbia_epic_mionica_3$/];

export function isKeptStageSeries(slug) {
  return KEPT_STAGE_SERIES.some((re) => re.test(slug));
}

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
    if (slug && /^[A-Za-z0-9_-]+$/.test(slug) && !isKeptStageSeries(slug)) slugs.add(slug);
  }
  return slugs;
}
