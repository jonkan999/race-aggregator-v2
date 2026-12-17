/** List-card LCP: first photo eager + high priority; second eager; rest lazy. */

export const EAGER_LIST_CARD_COUNT = 2;

const LOCAL_SIZES: Record<string, { width: number; height: number }> = {
  '/common_images/road-1-optimized.webp': { width: 800, height: 533 },
  '/common_images/road-2-optimized.webp': { width: 800, height: 533 },
  '/common_images/road-3-optimized.webp': { width: 800, height: 1207 },
  '/common_images/road-4-optimized.webp': { width: 800, height: 1207 },
  '/common_images/trail-1-optimized.webp': { width: 800, height: 534 },
  '/common_images/trail-2-optimized.webp': { width: 800, height: 533 },
  '/common_images/trail-3-optimized.webp': { width: 800, height: 533 },
  '/common_images/trail-4-optimized.webp': { width: 800, height: 531 },
};

const DEFAULT_SIZE = { width: 800, height: 533 };

export type CardImageAttrs = {
  width: number;
  height: number;
  loading: 'eager' | 'lazy';
  fetchPriority?: 'high';
  decoding?: 'async';
};

export function cardImageAttrs(src: string, index: number): CardImageAttrs {
  const { width, height } = LOCAL_SIZES[src] ?? DEFAULT_SIZE;
  const eager = index >= 0 && index < EAGER_LIST_CARD_COUNT;
  return {
    width,
    height,
    loading: eager ? 'eager' : 'lazy',
    fetchPriority: index === 0 ? 'high' : undefined,
    decoding: eager ? undefined : 'async',
  };
}