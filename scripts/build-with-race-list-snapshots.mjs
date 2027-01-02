#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLocalEnvFiles } from './lib/load-env.mjs';
import { getActiveMarketCode, resolveCountriesRoot } from './lib/market-config.mjs';
import { hasEnglishLocaleMirror } from '../src/lib/marketLocale.shared.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
loadLocalEnvFiles(root);
const snapshotDir = path.join(root, '.cache', 'race-list-build-snapshots');

function runNodeScript(scriptPath, args = [], extraEnv = {}, nodeArgs = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, scriptPath, ...args], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });

    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(scriptPath)} exited with code ${code ?? 1}`));
    });
    child.on('error', reject);
  });
}

function hideEnglishMirrorPagesForBuild(marketCode) {
  const enDir = path.join(root, 'src', 'pages', 'en');
  const hiddenDir = path.join(root, 'src', 'pages', '.en-mirror-off');
  if (hasEnglishLocaleMirror(resolveCountriesRoot(root), marketCode)) {
    return () => {};
  }
  if (!fs.existsSync(enDir)) return () => {};
  fs.rmSync(hiddenDir, { recursive: true, force: true });
  fs.renameSync(enDir, hiddenDir);
  console.log(`Native-English market ${marketCode}: excluded src/pages/en from this build.`);
  return () => {
    if (fs.existsSync(hiddenDir)) {
      fs.rmSync(enDir, { recursive: true, force: true });
      fs.renameSync(hiddenDir, enDir);
    }
  };
}

function runNpmScript(scriptName, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', scriptName], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });

    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm run ${scriptName} exited with code ${code ?? 1}`));
    });
    child.on('error', reject);
  });
}

function runAstroBuild(extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['./node_modules/astro/astro.js', 'build'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });

    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`astro build exited with code ${code ?? 1}`));
    });
    child.on('error', reject);
  });
}

async function main() {
  const activeMarketCode = getActiveMarketCode();
  const markersPath = path.join(root, 'public', `markers-${activeMarketCode}.json`);
  const markersBackup = fs.existsSync(markersPath) ? fs.readFileSync(markersPath, 'utf8') : null;

  fs.rmSync(snapshotDir, { recursive: true, force: true });
  fs.mkdirSync(snapshotDir, { recursive: true });

  const restoreEnglishMirrorPages = hideEnglishMirrorPagesForBuild(activeMarketCode);
  try {
    await runNodeScript('./scripts/export-race-list-snapshots.mjs', process.argv.slice(2), {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
    });

    // Calendar redirects depend on which city/county pages the snapshot makes
    // indexable. Generating them from committed JSON before this export left
    // new same-slug city calendars without the 308s the post-build check requires.
    await runNpmScript('sync:generated-redirects', {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
      MARKET_CODE: activeMarketCode,
    });
    await runNodeScript('./scripts/merge-vercel-redirects.mjs', [], {
      MARKET_CODE: activeMarketCode,
    });

    await runNodeScript('./scripts/build-browse-seo-cache.mjs', process.argv.slice(2), {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
      BROWSE_SEO_PROVIDER:
        process.env.BROWSE_SEO_PROVIDER ?? (process.env.OPENAI_API_KEY ? 'openai' : 'template'),
    });

    // Materialize the static map asset from the same build snapshot so deploys do not
    // depend on separately committed marker refreshes or a second Supabase read.
    await runNodeScript('./scripts/export-markers.mjs', [activeMarketCode], {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
    });

    await runAstroBuild({
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
    });

    await runNodeScript('./scripts/check-list-headings.mjs');
    await runNodeScript('./scripts/check-html-size-budget.mjs');
    await runNodeScript('./scripts/check-lcp-card-image.mjs');
    await runNodeScript(
      './scripts/check-calendar-scope-links.mjs',
      [],
      { RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir },
      ['--experimental-strip-types', '--import', './tests/register-ts-resolver.mjs'],
    );
    await runNodeScript('./scripts/check-event-schema.mjs');
    await runNodeScript('./scripts/generate-sitemap.mjs', [], {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
    });
    await runNodeScript('./scripts/check-sitemap.mjs', [], {
      RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir,
    });
    await runNodeScript('./scripts/check-calendar-hreflang.mjs', [], {}, ['--experimental-strip-types']);
    await runNodeScript(
      './scripts/check-duplicate-race-lists.mjs',
      [],
      { RACE_LIST_BUILD_SNAPSHOT_DIR: snapshotDir },
      ['--experimental-strip-types', '--import', './tests/register-ts-resolver.mjs'],
    );
    await runNodeScript('./scripts/check-redirect-chains.mjs', [], {}, ['--experimental-strip-types']);
  } finally {
    restoreEnglishMirrorPages();
    if (markersBackup == null) {
      fs.rmSync(markersPath, { force: true });
    } else {
      fs.mkdirSync(path.dirname(markersPath), { recursive: true });
      fs.writeFileSync(markersPath, markersBackup);
    }
    fs.rmSync(snapshotDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
