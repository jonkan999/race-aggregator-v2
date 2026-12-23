import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasEnglishLocaleMirror } from '../lib/marketLocale.shared.mjs';

/**
 * Drops `/en/*` routes for native-English markets (`primary_language: en`) at route
 * resolution time. Dynamic en routes already guard `getStaticPaths`; fixed `en/*.astro`
 * files do not support `getStaticPaths` without a `[param]` segment.
 */
export function englishMirrorRoutesIntegration() {
  return {
    name: 'english-mirror-routes',
    hooks: {
      'astro:routes:resolved': ({ routes }) => {
        const market = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();
        const countriesRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'countries');
        if (hasEnglishLocaleMirror(countriesRoot, market)) return;
        for (let index = routes.length - 1; index >= 0; index -= 1) {
          const entry = routes[index];
          const component = String(entry?.component ?? '').replaceAll('\\', '/');
          if (component.includes('/src/pages/en/')) {
            routes.splice(index, 1);
          }
        }
      },
    },
  };
}