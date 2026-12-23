import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { englishMirrorRoutesIntegration } from './src/integrations/english-mirror-routes.mjs';
import { raceListDatasetsIntegration } from './src/integrations/race-list-datasets.mjs';

const buildMarketCode = (process.env.MARKET_CODE ?? 'se').trim().toLowerCase();

export default defineConfig({
  integrations: [react(), raceListDatasetsIntegration(), englishMirrorRoutesIntegration()],
  output: 'static',
  vite: {
    define: {
      'process.env.MARKET_CODE': JSON.stringify(buildMarketCode),
    },
    build: {
      modulePreload: {
        resolveDependencies(_filename, deps) {
          return deps.filter((dep) => !dep.includes('mapbox-gl'));
        },
      },
    },
    optimizeDeps: {
      // Force a fresh prebundle in dev so React's JSX runtimes are served as
      // Vite-compatible ESM wrappers instead of stale cached output.
      force: true,
    },
    ssr: {
      noExternal: ['mapbox-gl'],
    },
  },
});
