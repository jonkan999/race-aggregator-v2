/**
 * Copies build-time race-list datasets into the static output and serves
 * them from the dev server. Pages write the files while rendering; this
 * integration only moves or serves that directory.
 */
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calendarScopeManifestDir } from '../lib/calendarScopeManifest.js';
import { RACE_LIST_DATA_URL_PREFIX, raceListDatasetDir } from '../lib/raceListIslandData.js';

function datasetFile(urlPath) {
  const pathname = urlPath.split('?')[0] ?? '';
  if (!pathname.startsWith(RACE_LIST_DATA_URL_PREFIX)) return null;
  const name = path.basename(pathname);
  if (!/^[\da-f]{20}\.json$/.test(name)) return null;
  return path.join(raceListDatasetDir(), name);
}

export function raceListDatasetsIntegration() {
  return {
    name: 'race-list-datasets',
    hooks: {
      'astro:build:start': () => {
        rmSync(raceListDatasetDir(), { recursive: true, force: true });
        mkdirSync(raceListDatasetDir(), { recursive: true });
        rmSync(calendarScopeManifestDir(), { recursive: true, force: true });
        mkdirSync(calendarScopeManifestDir(), { recursive: true });
      },
      'astro:build:done': ({ dir }) => {
        const source = raceListDatasetDir();
        if (!existsSync(source)) return;
        const names = readdirSync(source).filter((name) => name.endsWith('.json'));
        if (names.length === 0) return;
        const destination = path.join(fileURLToPath(dir), 'race-list-data');
        mkdirSync(destination, { recursive: true });
        for (const name of names) {
          cpSync(path.join(source, name), path.join(destination, name));
        }
        console.log(`Copied ${names.length} race-list dataset file(s) to ${destination}`);
      },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const file = datasetFile(req.url ?? '');
          if (!file) {
            next();
            return;
          }
          if (!existsSync(file)) {
            res.statusCode = 404;
            res.setHeader('content-type', 'text/plain; charset=utf-8');
            res.end('race list dataset not found');
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'public, max-age=31536000, immutable');
          createReadStream(file).pipe(res);
        });
      },
    },
  };
}
