import { hasEnglishMerge } from './content';
import { getActiveMarketCode } from './market';

export function activeBuildMarketCode(): string {
  return getActiveMarketCode();
}

/** Astro `getStaticPaths` for a single fixed page under `src/pages/en/*.astro`. */
export function englishMirrorSingleStaticPaths(): { params: Record<string, never> }[] {
  const country = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();
  return hasEnglishMerge(country) ? [{}] : [];
}

export function englishMirrorBuildEnabled(): boolean {
  return hasEnglishMerge(activeBuildMarketCode());
}