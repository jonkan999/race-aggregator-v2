/**
 * Build distance / type filter chips from YAML `category_mapping` (legacy shape).
 *
 * Two labels that share a canonical key and the same distance range (Norway
 * "Half Marathon" and "Halvmaraton") describe one race set. Callers that build
 * indexable URLs see only the survivor. The market-language label in
 * `verbose_local_distance_mapping` wins over the English source label.
 */
export type CategoryFilterOption =
  | { key: string; label: string; kind: 'distance'; minKm: number; maxKm: number }
  | { key: string; label: string; kind: 'type'; raceType: string };

export type CategorySynonymRetirement = {
  option: CategoryFilterOption;
  survivor: CategoryFilterOption;
};

function normalizeCategoryKeyToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function categoryKeyFromLabel(
  label: string,
  verboseLocalDistanceMapping?: Record<string, unknown>,
): string {
  const normalized = normalizeCategoryKeyToken(label);
  if (verboseLocalDistanceMapping && typeof verboseLocalDistanceMapping === 'object') {
    for (const [canonicalLabel, localLabel] of Object.entries(verboseLocalDistanceMapping)) {
      if (canonicalLabel === 'fallback' || typeof localLabel !== 'string') continue;
      if (normalizeCategoryKeyToken(localLabel) === normalized) {
        return normalizeCategoryKeyToken(canonicalLabel);
      }
    }
  }
  return normalized;
}

/** Every YAML entry, including labels that collapse onto one canonical category. */
export function parseCategoryFilterOptions(
  raw: unknown,
  verboseLocalDistanceMapping?: Record<string, unknown>,
): CategoryFilterOption[] {
  if (!raw || typeof raw !== 'object') return [];
  const out: CategoryFilterOption[] = [];
  for (const [label, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') {
      out.push({
        key: normalizeCategoryKeyToken(v),
        label,
        kind: 'type',
        raceType: v,
      });
      continue;
    }
    if (v && typeof v === 'object' && 'range' in v) {
      const r = (v as { range?: unknown }).range;
      if (Array.isArray(r) && r.length >= 2 && typeof r[0] === 'number' && typeof r[1] === 'number') {
        out.push({
          key: categoryKeyFromLabel(label, verboseLocalDistanceMapping),
          label,
          kind: 'distance',
          minKm: r[0],
          maxKm: r[1],
        });
      }
    }
  }
  return out;
}

function synonymGroupId(option: CategoryFilterOption): string {
  if (option.kind === 'type') return `type:${option.raceType.trim().toLowerCase()}`;
  return `distance:${option.key}:${option.minKm}:${option.maxKm}`;
}

/** True when the label is the market's own word for a different canonical distance name. */
function isMarketLocalLabel(label: string, verboseLocalDistanceMapping?: Record<string, unknown>): boolean {
  if (!verboseLocalDistanceMapping) return false;
  const labelToken = normalizeCategoryKeyToken(label);
  for (const [canonicalLabel, localLabel] of Object.entries(verboseLocalDistanceMapping)) {
    if (canonicalLabel === 'fallback' || typeof localLabel !== 'string') continue;
    if (normalizeCategoryKeyToken(localLabel) !== labelToken) continue;
    if (normalizeCategoryKeyToken(canonicalLabel) === labelToken) continue;
    return true;
  }
  return false;
}

function pickSynonymSurvivor(
  group: CategoryFilterOption[],
  verboseLocalDistanceMapping?: Record<string, unknown>,
): CategoryFilterOption {
  const localized = group.filter((option) => isMarketLocalLabel(option.label, verboseLocalDistanceMapping));
  return localized[0] ?? group[0];
}

/**
 * Collapse labels that would list the same races. YAML order is kept for the
 * survivor when neither label is the market-language form.
 */
export function collapseSynonymCategoryOptions(
  options: CategoryFilterOption[],
  verboseLocalDistanceMapping?: Record<string, unknown>,
): { kept: CategoryFilterOption[]; retired: CategorySynonymRetirement[] } {
  const groups = new Map<string, CategoryFilterOption[]>();
  const order: string[] = [];
  for (const option of options) {
    const id = synonymGroupId(option);
    const group = groups.get(id);
    if (group) {
      group.push(option);
      continue;
    }
    groups.set(id, [option]);
    order.push(id);
  }

  const kept: CategoryFilterOption[] = [];
  const retired: CategorySynonymRetirement[] = [];
  for (const id of order) {
    const group = groups.get(id) ?? [];
    const survivor = pickSynonymSurvivor(group, verboseLocalDistanceMapping);
    kept.push(survivor);
    for (const option of group) {
      if (option !== survivor) retired.push({ option, survivor });
    }
  }
  return { kept, retired };
}

export function categorySynonymRetirements(
  raw: unknown,
  verboseLocalDistanceMapping?: Record<string, unknown>,
): CategorySynonymRetirement[] {
  return collapseSynonymCategoryOptions(
    parseCategoryFilterOptions(raw, verboseLocalDistanceMapping),
    verboseLocalDistanceMapping,
  ).retired;
}

export function categoryFilterOptionsFromYaml(
  raw: unknown,
  verboseLocalDistanceMapping?: Record<string, unknown>,
): CategoryFilterOption[] {
  return collapseSynonymCategoryOptions(
    parseCategoryFilterOptions(raw, verboseLocalDistanceMapping),
    verboseLocalDistanceMapping,
  ).kept;
}

/** Backyard Ultra is a race-type category in YAML; English already exposes it as `/all-regions/backyard/`. */
export function isCollapsedEnglishBackyardRaceTypeCategory(
  locale: string | undefined,
  option: CategoryFilterOption,
): boolean {
  return (
    locale === 'en' &&
    option.kind === 'type' &&
    option.raceType.trim().toLowerCase() === 'backyard'
  );
}

export function englishBackyardRaceTypeCategoryOption(
  raw: unknown,
  verboseLocalDistanceMapping?: Record<string, unknown>,
): CategoryFilterOption | undefined {
  return parseCategoryFilterOptions(raw, verboseLocalDistanceMapping).find(
    (option) => option.kind === 'type' && option.raceType.trim().toLowerCase() === 'backyard',
  );
}
