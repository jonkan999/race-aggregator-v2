import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hashBuildOutput, HASH_VERSION } from '../scripts/lib/build-output-hash.mjs';
import { decideDeploy, readPreviousFromProject } from '../scripts/check-deploy-needed.mjs';

function makeOutput(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-output-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return dir;
}

const BASE = {
  'config.json': '{"version":3}',
  'static/index.html': '<h1>hi</h1>',
  'static/markers-se.json': '{"generatedAt":"2026-12-04T10:00:00.000Z","country":"se","markers":[1,2]}',
  'builds.json': '{"builds":[{"at":1}]}',
  'diagnostics/x.json': '{"t":1}',
};

test('hash ignores generatedAt in markers files, builds.json and diagnostics', () => {
  const a = hashBuildOutput(makeOutput(BASE));
  const b = hashBuildOutput(
    makeOutput({
      ...BASE,
      'static/markers-se.json': '{"generatedAt":"2027-01-01T00:00:00.000Z","country":"se","markers":[1,2]}',
      'builds.json': '{"builds":[{"at":2}]}',
      'diagnostics/x.json': '{"t":2}',
    }),
  );
  assert.equal(a.hash, b.hash);
  assert.equal(a.fileCount, 3);
});

test('hash changes when real content, markers data or a path changes', () => {
  const base = hashBuildOutput(makeOutput(BASE)).hash;
  assert.notEqual(base, hashBuildOutput(makeOutput({ ...BASE, 'static/index.html': '<h1>ho</h1>' })).hash);
  assert.notEqual(
    base,
    hashBuildOutput(
      makeOutput({ ...BASE, 'static/markers-se.json': '{"generatedAt":"x","country":"se","markers":[1,2,3]}' }),
    ).hash,
  );
  const renamed = { ...BASE };
  renamed['static/other.html'] = renamed['static/index.html'];
  delete renamed['static/index.html'];
  assert.notEqual(base, hashBuildOutput(makeOutput(renamed)).hash);
});

test('hash only strips generatedAt from markers files', () => {
  const withStamp = (stamp) => makeOutput({ ...BASE, 'static/data.json': `{"generatedAt":"${stamp}"}` });
  assert.notEqual(hashBuildOutput(withStamp('a')).hash, hashBuildOutput(withStamp('b')).hash);
});

test('hash does not depend on file creation order', () => {
  const reversed = Object.fromEntries(Object.entries(BASE).reverse());
  assert.equal(hashBuildOutput(makeOutput(BASE)).hash, hashBuildOutput(makeOutput(reversed)).hash);
});

test('empty or missing output directories throw', () => {
  assert.throws(() => hashBuildOutput(path.join(os.tmpdir(), 'does-not-exist-xyz')));
  assert.throws(() => hashBuildOutput(fs.mkdtempSync(path.join(os.tmpdir(), 'empty-'))));
  assert.match(HASH_VERSION, /^v\d+$/);
});

const NOW = Date.parse('2026-12-05T12:00:00Z');
const prev = (over = {}) => ({ hash: 'abc', createdAtMs: NOW - 5 * 3_600_000, readyState: 'READY', ...over });

test('unchanged output on a recent READY production deploy is skipped', () => {
  const d = decideDeploy({ currentHash: 'abc', previous: prev(), nowMs: NOW });
  assert.equal(d.deploy, false);
});

test('changed output deploys', () => {
  assert.equal(decideDeploy({ currentHash: 'def', previous: prev(), nowMs: NOW }).deploy, true);
});

test('force always deploys, even when unchanged', () => {
  const d = decideDeploy({ currentHash: 'abc', previous: prev(), force: true, nowMs: NOW });
  assert.equal(d.deploy, true);
  assert.match(d.reason, /forced/);
});

test('missing previous info deploys (fail open)', () => {
  assert.equal(decideDeploy({ currentHash: 'abc', previous: null, nowMs: NOW }).deploy, true);
  assert.equal(decideDeploy({ currentHash: 'abc', previous: prev({ hash: '' }), nowMs: NOW }).deploy, true);
  assert.equal(decideDeploy({ currentHash: 'abc', previous: prev({ readyState: 'ERROR' }), nowMs: NOW }).deploy, true);
});

test('unchanged output older than the max age is refreshed', () => {
  const old = prev({ createdAtMs: NOW - 80 * 3_600_000 });
  assert.equal(decideDeploy({ currentHash: 'abc', previous: old, nowMs: NOW }).deploy, true);
  assert.equal(decideDeploy({ currentHash: 'abc', previous: old, nowMs: NOW, maxAgeHours: 100 }).deploy, false);
  const unknownAge = prev({ createdAtMs: NaN });
  assert.equal(decideDeploy({ currentHash: 'abc', previous: unknownAge, nowMs: NOW }).deploy, true);
});

test('reads the serving production deployment from the project payload', () => {
  const project = {
    targets: { production: { id: 'dpl_1', createdAt: 123, readyState: 'READY', meta: { outputHash: 'h1', other: 'x' } } },
  };
  assert.deepEqual(readPreviousFromProject(project), { hash: 'h1', createdAtMs: 123, readyState: 'READY' });
  assert.equal(readPreviousFromProject({}), null);
  assert.equal(readPreviousFromProject({ targets: { production: { id: 'x', createdAt: 1, meta: {} } } }).hash, '');
});
