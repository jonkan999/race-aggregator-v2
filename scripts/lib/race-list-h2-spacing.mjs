/** Mirror of src/lib/raceListH2.ts spacing rules for build-time dist checks. */

export const H2_DATE_PARTICLES = ['from', 'von', 'bis', 'to', 'od', 'do'];

const GLUED_PARTICLE_PATTERNS = [
  /^(von|bis|from)(?=[A-ZÀ-ž])/,
  /^(od|do)(?=[a-zà-ž])/,
  /^to(?=[A-ZÀ-ž])/,
];

export function collapseHeadingSpaces(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const GLUED_PARTICLE_FALSE_POSITIVES = new Set(['dos', 'das']);

export function tokenHasGluedDateParticle(token) {
  const word = String(token ?? '');
  if (!word) return false;
  const lower = word.toLocaleLowerCase();
  if (H2_DATE_PARTICLES.includes(lower)) return false;
  if (GLUED_PARTICLE_FALSE_POSITIVES.has(lower)) return false;
  return GLUED_PARTICLE_PATTERNS.some((pattern) => pattern.test(word));
}

export function findRaceListH2SpacingProblems(text) {
  const h2 = collapseHeadingSpaces(text);
  const problems = [];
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