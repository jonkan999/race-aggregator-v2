/**
 * Calendar list H2 (subheading under the composed H1).
 * Browser-safe: the race-list island imports this.
 */

import { formatDateRange, regionHeading, type PlaceForms } from './placePhrases';

/** Glued date-range particle plus month when there is no space between them (vonDezember, odgrudzień). */
export const H2_DATE_PARTICLES = ['from', 'von', 'bis', 'to', 'od', 'do'];

const GLUED_PARTICLE_PATTERNS = [
  /^(von|bis|from)(?=[A-ZÀ-ž])/,
  /^(od|do)(?=[a-zà-ž])/,
  /^to(?=[A-ZÀ-ž])/,
];

export function collapseHeadingSpaces(value: string): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const GLUED_PARTICLE_FALSE_POSITIVES = new Set(['dos', 'das']);

export function tokenHasGluedDateParticle(token: string): boolean {
  const word = String(token ?? '');
  if (!word) return false;
  const lower = word.toLocaleLowerCase();
  if (H2_DATE_PARTICLES.includes(lower)) return false;
  if (GLUED_PARTICLE_FALSE_POSITIVES.has(lower)) return false;
  return GLUED_PARTICLE_PATTERNS.some((pattern) => pattern.test(word));
}

export function composeRaceListH2(parts: {
  categoryPrefix?: string;
  categoryLabel?: string;
  categorySuffix?: string;
  regionSeparator?: string;
  regionLabel?: string;
  dateRange?: string;
}): string {
  const tokens = [
    parts.categoryPrefix,
    parts.categoryLabel,
    parts.categorySuffix,
    parts.regionSeparator,
    parts.regionLabel,
    parts.dateRange,
  ]
    .map((token) => collapseHeadingSpaces(token))
    .filter(Boolean);
  return collapseHeadingSpaces(tokens.join(' '));
}

export function findRaceListH2SpacingProblems(text: string): string[] {
  const h2 = collapseHeadingSpaces(text);
  const problems: string[] = [];
  if (!h2) return problems;
  if (/\s{2,}/.test(text)) problems.push('double-space');
  for (const token of h2.split(' ')) {
    if (tokenHasGluedDateParticle(token)) {
      problems.push('particle-glued-to-month');
      break;
    }
  }
  return problems;
}

export function buildRaceListH2(args: {
  placeForms?: PlaceForms | null;
  locale?: 'native' | 'en';
  categoryPrefix: string;
  categoryLabel: string;
  categorySuffix: string;
  regionSeparator: string;
  regionName: string;
  dateFrom: string;
  dateTo: string;
  fromParticle?: string;
  toParticle?: string;
  singleParticle?: string;
  monthMapping: Record<string, string>;
  translationLocale: string;
}): string {
  const {
    placeForms,
    locale = 'native',
    categoryPrefix,
    categoryLabel,
    categorySuffix,
    regionSeparator,
    regionName,
    dateFrom,
    dateTo,
    fromParticle = '',
    toParticle = '',
    singleParticle = '',
    monthMapping,
    translationLocale,
  } = args;

  const regionParts = regionHeading({
    forms: placeForms,
    locale,
    name: regionName,
    separator: regionSeparator,
  });

  let dateRange = '';
  if (dateFrom && dateTo) {
    const read = (value: string) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
      if (match) return { year: Number(match[1]), month: match[2] };
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return null;
      return { year: date.getFullYear(), month: String(date.getMonth() + 1).padStart(2, '0') };
    };
    const from = read(dateFrom);
    const to = read(dateTo);
    if (from && to) {
      const localeCode = locale === 'en' ? 'en' : translationLocale || 'sv';
      dateRange = formatDateRange({
        forms: placeForms,
        locale,
        yearFrom: from.year,
        monthFrom: from.month,
        yearTo: to.year,
        monthTo: to.month,
        fromParticle,
        toParticle,
        singleParticle,
        monthName: (monthKey) => {
          const stored = monthMapping[monthKey];
          if (stored) return stored;
          const date = new Date(Date.UTC(2026, Number(monthKey) - 1, 1));
          return date.toLocaleString(localeCode, { month: 'long', timeZone: 'UTC' });
        },
      });
    }
  }

  return composeRaceListH2({
    categoryPrefix,
    categoryLabel,
    categorySuffix,
    regionSeparator: regionParts.separator,
    regionLabel: regionParts.region,
    dateRange,
  });
}