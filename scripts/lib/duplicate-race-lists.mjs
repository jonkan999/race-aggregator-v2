/**
 * Indexable calendar pages in one locale whose race-id sets are nearly the same.
 * Jaccard similarity |A ∩ B| / |A ∪ B|. Native and English twins are translations
 * and are compared separately, not against each other.
 */

export const DUPLICATE_RACE_LIST_THRESHOLD = 0.9;

const PATH_STAR = '/:path*';

export function normalizeCalendarPath(value) {
  let path = String(value ?? '').trim();
  if (!path) return '';
  const hash = path.indexOf('#');
  if (hash !== -1) path = path.slice(0, hash);
  const query = path.indexOf('?');
  if (query !== -1) path = path.slice(0, query);
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1 && path.endsWith('/')) return path;
  return path.endsWith('/') ? path : `${path}/`;
}

export function jaccardSimilarity(leftIds, rightIds) {
  const left = leftIds instanceof Set ? leftIds : new Set(leftIds);
  const right = rightIds instanceof Set ? rightIds : new Set(rightIds);
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  for (const id of small) {
    if (large.has(id)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function redirectBase(value) {
  let base = String(value ?? '');
  if (base.endsWith(PATH_STAR)) base = base.slice(0, -PATH_STAR.length);
  return normalizeCalendarPath(base);
}

/**
 * source path → final destination path, after collapsing chains.
 * Grouped `:slug(a|b)` sources are expanded so each concrete path resolves.
 */
export function redirectDestinationMap(redirects) {
  const bySource = new Map();
  for (const redirect of redirects ?? []) {
    const source = String(redirect.source ?? '');
    const destination = redirectBase(redirect.destination);
    const grouped = /^(.*)\/:slug\(([A-Za-z0-9_|-]+)\)\/:path\*$/.exec(source);
    if (grouped) {
      const [, prefix, alternatives] = grouped;
      for (const slug of alternatives.split('|')) {
        const key = normalizeCalendarPath(`${prefix}/${slug}`);
        if (!bySource.has(key)) bySource.set(key, destination);
      }
      continue;
    }
    const key = redirectBase(source);
    if (!bySource.has(key)) bySource.set(key, destination);
  }

  const resolved = new Map();
  for (const source of bySource.keys()) {
    let destination = bySource.get(source);
    const seen = new Set([source]);
    for (let hop = 0; hop < 10; hop += 1) {
      const next = bySource.get(destination);
      if (!next) break;
      if (seen.has(destination)) {
        destination = '';
        break;
      }
      seen.add(destination);
      destination = next;
    }
    if (destination && destination !== source) resolved.set(source, destination);
  }
  return resolved;
}

export function allowlistPairKey(locale, left, right) {
  const paths = [normalizeCalendarPath(left), normalizeCalendarPath(right)].sort();
  return `${locale}\u0000${paths[0]}\u0000${paths[1]}`;
}

/**
 * County- and city-scoped calendars are different page types (province vs town intent).
 * A high Jaccard score here is expected and is not treated as a duplicate URL problem.
 * Same-slug collisions are handled with region-city-overlap 308s; near-identical race sets
 * without same slug are allowlisted per market when both pages stay indexable (see CZ pairs).
 */
export function isIncomparableBrowseScopePair(left, right) {
  const leftScope = String(left.scopeKind ?? '');
  const rightScope = String(right.scopeKind ?? '');
  return (
    (leftScope === 'city' && rightScope === 'county') || (leftScope === 'county' && rightScope === 'city')
  );
}

/**
 * @param {Array<{ locale: string, path: string, raceIds: string[], canonicalPath?: string, scopeKind?: string }>} pages
 * @param {{ threshold?: number, allowlist?: Array<{ locale: string, paths: string[] }>, redirectTo?: Map<string, string> }} [options]
 */
export function findDuplicateRaceLists(pages, options = {}) {
  const threshold = options.threshold ?? DUPLICATE_RACE_LIST_THRESHOLD;
  const redirectTo = options.redirectTo ?? new Map();
  const allowed = new Set(
    (options.allowlist ?? []).map((pair) => allowlistPairKey(pair.locale, pair.paths[0], pair.paths[1])),
  );

  const indexable = [];
  for (const page of pages) {
    const path = normalizeCalendarPath(page.path);
    if (!path) continue;
    if (redirectTo.has(path)) continue;
    const raceIds = [...new Set((page.raceIds ?? []).filter((id) => typeof id === 'string' && id))];
    if (raceIds.length === 0) continue;
    const canonicalPath = normalizeCalendarPath(page.canonicalPath || path);
    indexable.push({
      locale: String(page.locale ?? ''),
      path,
      canonicalPath,
      raceIds,
      scopeKind: page.scopeKind ? String(page.scopeKind) : '',
    });
  }

  const duplicates = [];
  for (let i = 0; i < indexable.length; i += 1) {
    for (let j = i + 1; j < indexable.length; j += 1) {
      const left = indexable[i];
      const right = indexable[j];
      if (left.locale !== right.locale) continue;
      if (left.path === right.path) continue;
      if (left.canonicalPath === right.path || right.canonicalPath === left.path) continue;
      if (isIncomparableBrowseScopePair(left, right)) continue;
      if (allowed.has(allowlistPairKey(left.locale, left.path, right.path))) continue;
      const similarity = jaccardSimilarity(left.raceIds, right.raceIds);
      if (similarity + 1e-12 < threshold) continue;
      duplicates.push({
        locale: left.locale,
        left: left.path,
        right: right.path,
        similarity,
        leftCount: left.raceIds.length,
        rightCount: right.raceIds.length,
      });
    }
  }

  duplicates.sort(
    (a, b) => b.similarity - a.similarity || a.left.localeCompare(b.left) || a.right.localeCompare(b.right),
  );
  return duplicates;
}
