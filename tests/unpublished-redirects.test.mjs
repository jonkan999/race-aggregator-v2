import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(repoRoot, 'config/redirects');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('-unpublished.json'));
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

test('unpublished redirect files are market-scoped permanent redirects with unique sources', () => {
  assert.ok(files.length > 0);
  for (const f of files) {
    const conf = load(f);
    const code = f.replace('-unpublished.json', '');
    assert.equal(conf.market, code, f);
    const seen = new Set();
    for (const r of conf.redirects) {
      assert.ok(r.source.startsWith('/') && r.destination.startsWith('/'), `${f}: ${r.source}`);
      assert.notEqual(r.permanent, false, `${f}: ${r.source}`);
      assert.ok(!r.market || r.market === code, `${f}: ${r.source}`);
      assert.ok(!seen.has(r.source), `${f}: duplicate ${r.source}`);
      seen.add(r.source);
    }
  }
});

test('every retired PL race page 308s on the native and /en/ paths, including the Smak Maraton series', () => {
  const conf = load('pl-unpublished.json');
  const bySlug = new Map();
  for (const r of conf.redirects) {
    const m = r.source.match(/^\/(strony_biegow|en\/race-pages)\/([^/]+)(\/|\/:path\*)?$/);
    if (!m) continue;
    const entry = bySlug.get(m[2]) ?? new Set();
    entry.add(`${m[1]}${m[3] ?? ''}`);
    bySlug.set(m[2], entry);
    if (m[1] === 'en/race-pages') assert.match(r.destination, /^\/en\//, r.source);
    else assert.doesNotMatch(r.destination, /^\/en\//, r.source);
  }
  for (const [slug, forms] of bySlug) {
    for (const f of ['strony_biegow', 'strony_biegow/', 'strony_biegow/:path*', 'en/race-pages', 'en/race-pages/', 'en/race-pages/:path*']) {
      assert.ok(forms.has(f), `${slug} lacks ${f}`);
    }
  }
  const smak = [...bySlug.keys()].filter((s) => /(^|_)smak_maraton/.test(s));
  assert.ok(smak.length >= 24, `Smak Maraton slugs redirected: ${smak.length}`);
  for (const r of conf.redirects.filter((x) => /smak_maraton/.test(x.source))) {
    assert.ok(['/kalendarz-biegow/miasta/warszawa/', '/en/race-calendar/cities/warszawa/'].includes(r.destination), r.source);
  }
});

test('kept stage series: origin pages have no unpublished redirect, neighbour copies 308 to the calendar root, seed keeps them published', async () => {
  const { loadUnpublishedSlugs } = await import('../scripts/lib/unpublished-slugs.mjs');
  const groups = [
    { origin: 'pl', match: (s) => /^kresowe_trail_\d+$/.test(s) },
    { origin: 'pl', match: (s) => /^grand_prix_biskupca_[234]$/.test(s) },
    { origin: 'no', match: (s) => s === 'team_macody_kvalomilen_4_lop' },
    { origin: 'rs', match: (s) => s === 'serbia_epic_mionica_3' },
  ];
  for (const f of files) {
    const cc = f.replace('-unpublished.json', '');
    const retired = loadUnpublishedSlugs(repoRoot, cc);
    for (const g of groups) {
      const hits = load(f).redirects.filter((r) => {
        const parts = r.source.replace('/:path*', '').split('/').filter(Boolean);
        return g.match(parts.at(-1) ?? '');
      });
      if (cc === g.origin) assert.equal(hits.length, 0, `${f}: origin page must serve 200`);
      for (const r of hits) {
        assert.ok(!/\/(strony_biegow|race-pages)\//.test(r.destination + '/'), `${f}: neighbour copy to root`);
      }
      for (const slug of retired) assert.ok(!g.match(slug), `${cc}: seed would unpublish ${slug}`);
    }
  }
});
