import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { raceListDatasetsIntegration } from './src/integrations/race-list-datasets.mjs';

export default defineConfig({
  integrations: [react(), raceListDatasetsIntegration()],
  output: 'static',
  vite: {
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
