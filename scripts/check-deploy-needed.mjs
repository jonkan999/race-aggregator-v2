#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashBuildOutput } from './lib/build-output-hash.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '..');

export const DEFAULT_MAX_AGE_HOURS = 72;

/**
 * Decide whether a built market has to be deployed.
 *
 * `previous` describes the production deployment the project serves right now:
 * { hash, createdAtMs, readyState } or null when it could not be read.
 * Anything unexpected deploys, so a skip only happens when production is READY,
 * recorded a hash, that hash equals the new one and the deployment is recent.
 */
export function decideDeploy({ currentHash, previous, force = false, nowMs = Date.now(), maxAgeHours = DEFAULT_MAX_AGE_HOURS }) {
  if (force) return { deploy: true, reason: 'forced deploy requested' };
  if (!previous) return { deploy: true, reason: 'could not read the current production deployment' };
  if (!previous.hash) return { deploy: true, reason: 'current production deployment has no recorded output hash' };
  if (previous.readyState && previous.readyState !== 'READY') {
    return { deploy: true, reason: `current production deployment is ${previous.readyState}` };
  }
  if (previous.hash !== currentHash) return { deploy: true, reason: 'built output changed' };
  const ageHours = Number.isFinite(previous.createdAtMs) ? (nowMs - previous.createdAtMs) / 3_600_000 : Infinity;
  if (!(ageHours <= maxAgeHours)) {
    return { deploy: true, reason: `output unchanged but production deploy is older than ${maxAgeHours}h, refreshing` };
  }
  return { deploy: false, reason: `built output identical to production (deployed ${ageHours.toFixed(1)}h ago)` };
}

export function readPreviousFromProject(project) {
  const target = project?.targets?.production;
  if (!target) return null;
  return {
    hash: String(target.meta?.outputHash ?? ''),
    createdAtMs: Number(target.createdAt ?? target.created ?? NaN),
    readyState: String(target.readyState ?? ''),
  };
}

async function fetchProject({ projectId, orgId, token }) {
  const url = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}`);
  if (orgId && orgId.startsWith('team_')) url.searchParams.set('teamId', orgId);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Vercel API ${response.status} for project ${projectId}`);
  return response.json();
}

function parseArg(argv, name) {
  const prefix = `--${name}=`;
  const arg = argv.find((entry) => entry.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : '';
}

function writeOutputs({ deploy, hash, reason, market, stats }) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `deploy=${deploy}\noutput_hash=${hash}\n`, 'utf8');
  }
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(
      summaryPath,
      `- **${market || 'market'}**: ${deploy ? 'deploying' : 'skipped'} (${reason}). ` +
        `Output ${stats.fileCount} files, ${(stats.totalBytes / 1048576).toFixed(1)} MB, hash \`${hash.slice(0, 12)}\`\n`,
      'utf8',
    );
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const outputDir = path.resolve(repoRoot, parseArg(argv, 'output-dir') || '.vercel/output');
  const force = /^(1|true|yes)$/i.test(parseArg(argv, 'force') || process.env.FORCE_DEPLOY || '');
  const maxAgeHours = Number(parseArg(argv, 'max-age-hours') || DEFAULT_MAX_AGE_HOURS);
  const market = process.env.MARKET_CODE || '';

  const stats = hashBuildOutput(outputDir);
  let previous = null;
  if (!force) {
    try {
      const project = await fetchProject({
        projectId: process.env.VERCEL_PROJECT_ID,
        orgId: process.env.VERCEL_ORG_ID,
        token: process.env.VERCEL_TOKEN,
      });
      previous = readPreviousFromProject(project);
    } catch (error) {
      console.warn(`::warning title=Deploy check failed::${error.message}. Deploying to be safe.`);
    }
  }
  const decision = decideDeploy({ currentHash: stats.hash, previous, force, maxAgeHours });
  console.log(`[${market}] ${decision.deploy ? 'DEPLOY' : 'SKIP'}: ${decision.reason}`);
  console.log(`[${market}] output hash ${stats.hash} (${stats.fileCount} files)`);
  writeOutputs({ deploy: decision.deploy, hash: stats.hash, reason: decision.reason, market, stats });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Never block a deploy because the check itself broke.
    console.warn(`::warning title=Deploy check crashed::${error.message}. Deploying to be safe.`);
    const outputPath = process.env.GITHUB_OUTPUT;
    if (outputPath) fs.appendFileSync(outputPath, 'deploy=true\noutput_hash=\n', 'utf8');
  });
}
