import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Content hash of a `vercel build` output directory (.vercel/output).
 *
 * Deploy Markets uses it to skip `vercel deploy` when a market's built output is
 * byte-identical (after normalizing known build-time noise) to what production
 * already serves. Bump HASH_VERSION to force one redeploy of every market.
 */
export const HASH_VERSION = 'v1';

// Root-level entries of .vercel/output that describe the build, not the site.
const IGNORED_ROOT_ENTRIES = new Set(['builds.json', 'diagnostics']);

// public/markers-<cc>.json is regenerated on every build with a fresh generatedAt
// stamp that nothing reads; without stripping it no two builds would ever match.
const MARKERS_FILE = /(^|\/)markers-[a-z]{2}\.json$/;
const GENERATED_AT = /"generatedAt":"[^"]*",?/;

export function normalizeFileForHash(relPath, content) {
  if (MARKERS_FILE.test(relPath)) {
    return Buffer.from(content.toString('utf8').replace(GENERATED_AT, ''), 'utf8');
  }
  return content;
}

function listFiles(rootDir) {
  const files = [];
  const walk = (dir, relDir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (!relDir && IGNORED_ROOT_ENTRIES.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, rel);
      else files.push({ abs, rel, symlink: entry.isSymbolicLink() });
    }
  };
  walk(rootDir, '');
  return files;
}

/**
 * @returns {{ hash: string, fileCount: number, totalBytes: number }}
 */
export function hashBuildOutput(rootDir) {
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    throw new Error(`Build output directory not found: ${rootDir}`);
  }
  const files = listFiles(rootDir);
  if (files.length === 0) {
    throw new Error(`Build output directory is empty: ${rootDir}`);
  }
  const overall = crypto.createHash('sha256');
  overall.update(`${HASH_VERSION}\n`);
  let totalBytes = 0;
  for (const file of files) {
    const content = file.symlink
      ? Buffer.from(`symlink:${fs.readlinkSync(file.abs)}`, 'utf8')
      : normalizeFileForHash(file.rel, fs.readFileSync(file.abs));
    totalBytes += content.length;
    const fileHash = crypto.createHash('sha256').update(content).digest('hex');
    overall.update(`${file.rel}\0${fileHash}\n`);
  }
  return { hash: overall.digest('hex'), fileCount: files.length, totalBytes };
}
