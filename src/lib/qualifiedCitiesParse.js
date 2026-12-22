/**
 * Qualified cities YAML may be either:
 * - { cities: [...] } (collector v2 canonical)
 * - a bare top-level array (legacy / early sync)
 */
export function qualifiedCitiesEntriesFromParsed(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.cities)) {
    return parsed.cities;
  }
  return [];
}

/** @param {Record<string, unknown>} entry */
export function nearbyRaceCountFromEntry(entry) {
  if (typeof entry.nearby_race_count === 'number' && Number.isFinite(entry.nearby_race_count)) {
    return entry.nearby_race_count;
  }
  if (typeof entry.eligible_races === 'number' && Number.isFinite(entry.eligible_races)) {
    return entry.eligible_races;
  }
  if (typeof entry.eligible_race_count === 'number' && Number.isFinite(entry.eligible_race_count)) {
    return entry.eligible_race_count;
  }
  return 0;
}

/**
 * @param {unknown} parsed
 * @returns {Array<{ label: string; aliases: string[]; nearbyRaceCount: number }>}
 */
export function normalizeQualifiedCitiesFromParsed(parsed) {
  return qualifiedCitiesEntriesFromParsed(parsed)
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const label = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!label) return null;

      const extraAliases = Array.isArray(entry.aliases)
        ? entry.aliases
            .filter((value) => typeof value === 'string')
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
      const aliases = Array.from(
        new Set(
          [label, entry.original_name, ...extraAliases]
            .filter((value) => typeof value === 'string')
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      );

      const countyKey =
        typeof entry.county === 'string' && entry.county.trim() ? entry.county.trim() : '';

      return {
        label,
        aliases,
        nearbyRaceCount: nearbyRaceCountFromEntry(/** @type {Record<string, unknown>} */ (entry)),
        countyKey,
      };
    })
    .filter((entry) => entry !== null);
}