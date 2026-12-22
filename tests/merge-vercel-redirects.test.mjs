import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  compactRedirects,
  filterConfigsForMarket,
  loadRedirectConfigs,
  vercelRedirectsFromConfigs,
  mergeVercelConfig,
  mergeVercelRedirects,
  redirectToRoute,
  sanitizeRedirects,
  isSelfRedirect,
  isSelfRedirectRoute,
} from '../scripts/merge-vercel-redirects.mjs';
import {
  IMMUTABLE_CACHE_CONTROL,
  VERCEL_CACHE_HEADER_ROUTES,
} from '../scripts/lib/vercel-cache-routes.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNICODE_FOLDER = 'bėgimo_puslapiai';
const ASCII_FOLDER = 'begimo_puslapiai';

test('LT redirect file is a one-off 308, not a generate-market-routes output', () => {
  const configs = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const lt = configs.find((config) => config.id === 'lt-begimo-puslapiai');
  assert.ok(lt, 'expected config/redirects/lt-begimo-puslapiai.json');
  assert.equal(lt.market, 'lt');
  assert.deepEqual(
    lt.redirects.map((redirect) => redirect.source),
    [`/${UNICODE_FOLDER}/:path*`, `/b%C4%97gimo_puslapiai/:path*`],
  );
  assert.ok(lt.redirects.every((redirect) => redirect.destination === `/${ASCII_FOLDER}/:path*`));
  assert.ok(lt.redirects.every((redirect) => redirect.permanent === true));
});

test('DK København county slug is a one-off 308 onto Hovedstaden, not a generated route', () => {
  const configs = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const dk = configs.find((config) => config.id === 'dk-kobenhavn');
  assert.ok(dk, 'expected config/redirects/dk-kobenhavn.json');
  assert.equal(dk.market, 'dk');
  assert.deepEqual(dk.redirects, [
    {
      source: '/lobekalender/kobenhavn/:path*',
      destination: '/lobekalender/hovedstaden/:path*',
      permanent: true,
    },
  ]);
});

test('path-star redirects become 308 routes that preserve the rest of the path', () => {
  const route = redirectToRoute({
    source: `/${UNICODE_FOLDER}/:path*`,
    destination: `/${ASCII_FOLDER}/:path*`,
    permanent: true,
  });
  assert.equal(route.status, 308);
  assert.equal(route.headers.Location, `/${ASCII_FOLDER}/$1`);
  assert.match('/bėgimo_puslapiai/vilniaus_maratonas/', new RegExp(route.src));
  assert.match('/bėgimo_puslapiai', new RegExp(route.src));
});

test('DK county path-star 308 preserves nested browse suffixes', () => {
  const route = redirectToRoute({
    source: '/lobekalender/kobenhavn/:path*',
    destination: '/lobekalender/hovedstaden/:path*',
    permanent: true,
  });
  assert.equal(route.status, 308);
  assert.equal(route.headers.Location, '/lobekalender/hovedstaden/$1');
  assert.match('/lobekalender/kobenhavn', new RegExp(route.src));
  assert.match('/lobekalender/kobenhavn/', new RegExp(route.src));
  assert.match('/lobekalender/kobenhavn/landsvej/', new RegExp(route.src));
  assert.doesNotMatch('/lobekalender/kobenhavn-east', new RegExp(route.src));
});

test('merge prepends managed 308s and keeps the WAF deny route', () => {
  const wafRoute = {
    src: '/(.*)',
    has: [{ type: 'header', key: 'x-vercel-ip-country', value: { inc: ['BR'] } }],
    mitigate: { action: 'deny' },
  };
  const merged = mergeVercelConfig(
    { framework: 'astro', routes: [wafRoute] },
    [
      {
        id: 'lt-begimo-puslapiai',
        market: 'lt',
        redirects: [
          {
            source: `/${UNICODE_FOLDER}/:path*`,
            destination: `/${ASCII_FOLDER}/:path*`,
            permanent: true,
          },
        ],
      },
    ],
  );

  assert.equal(merged.redirects.length, 1);
  assert.equal(merged.routes[0].status, 308);
  const waf = merged.routes.find((route) => route.mitigate?.action === 'deny');
  assert.deepEqual(waf, wafRoute);
  const wafIdx = merged.routes.indexOf(waf);
  assert.deepEqual(
    merged.routes.slice(wafIdx + 1, wafIdx + 1 + VERCEL_CACHE_HEADER_ROUTES.length),
    VERCEL_CACHE_HEADER_ROUTES,
  );
});

test('generate-market-routes.mjs does not own vercel.json or the LT redirect file', () => {
  const generator = fs.readFileSync(path.join(repoRoot, 'scripts/generate-market-routes.mjs'), 'utf8');
  assert.equal(generator.includes('vercel.json'), false);
  assert.equal(generator.includes('config/redirects'), false);
  assert.equal(generator.includes('merge-vercel-redirects'), false);
});

test('merge is idempotent and does not drop existing WAF routes', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-redirects-'));
  const vercelPath = path.join(tempDir, 'vercel.json');
  const redirectsDir = path.join(tempDir, 'redirects');
  fs.mkdirSync(redirectsDir);
  fs.writeFileSync(
    vercelPath,
    `${JSON.stringify(
      {
        framework: 'astro',
        routes: [
          {
            src: '/(.*)',
            mitigate: { action: 'deny' },
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  fs.copyFileSync(
    path.join(repoRoot, 'config/redirects/lt-begimo-puslapiai.json'),
    path.join(redirectsDir, 'lt-begimo-puslapiai.json'),
  );

  const first = mergeVercelRedirects({ vercelPath, redirectsDir, market: 'lt' });
  const second = mergeVercelRedirects({ vercelPath, redirectsDir, market: 'lt' });
  const parsed = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.equal(parsed.redirects.length, 2);
  assert.equal(parsed.routes.filter((route) => route.status === 308).length, 2);
  assert.equal(parsed.routes.find((route) => route.mitigate?.action === 'deny')?.mitigate?.action, 'deny');
});

test('fallbackRoutes go after the filesystem handle and collapse :path* sources', async () => {
  const { mergeVercelConfig, redirectToRoute } = await import('../scripts/merge-vercel-redirects.mjs');
  const collapse = redirectToRoute({ source: '/old/x/:path*', destination: '/list/' });
  assert.equal(collapse.src, '^/old/x(?:/(.*))?$');
  assert.equal(collapse.headers.Location, '/list/');
  const base = { routes: [{ src: '/(.*)', mitigate: { action: 'deny' } }, { handle: 'filesystem' }, { src: '^/stale$', headers: { Location: '/' }, status: 308 }] };
  const cfg = [{ id: 'x', redirects: [], fallbackRoutes: [{ src: '^/a/(.+)/[^/]+/?$', destination: '/a/$1/' }] }];
  const merged = mergeVercelConfig(base, cfg);
  const fs = merged.routes.findIndex((r) => r.handle === 'filesystem');
  assert.equal(merged.routes.filter((r) => r.handle === 'filesystem').length, 1);
  assert.deepEqual(merged.routes.slice(fs + 1), [{ src: '^/a/(.+)/[^/]+/?$', headers: { Location: '/a/$1/' }, status: 308 }]);
  assert.deepEqual(mergeVercelConfig(merged, cfg), merged);
});

test('committed vercel.json is a slim baseline under the Vercel git validation budget', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const routes = Array.isArray(vercelJson.routes) ? vercelJson.routes : [];
  const redirects = Array.isArray(vercelJson.redirects) ? vercelJson.redirects : [];
  assert.ok(
    routes.length + redirects.length < 64,
    `committed vercel.json should only hold cache routes and filesystem; got ${routes.length} routes and ${redirects.length} redirects`,
  );
  const redirect308 = routes.filter((route) => route?.status === 308 && route.headers?.Location);
  assert.equal(redirect308.length, 0, 'baseline vercel.json must not embed merged 308 routes');
  assert.equal(redirects.length, 0, 'baseline vercel.json must not embed merged redirects');
});

test('committed vercel.json includes immutable cache for content-hashed race-list datasets', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const routes = Array.isArray(vercelJson.routes) ? vercelJson.routes : [];
  const fsIndex = routes.findIndex((route) => route && route.handle === 'filesystem');
  assert.ok(fsIndex > 0, 'expected filesystem handle in vercel.json routes');
  const beforeFs = routes.slice(0, fsIndex);
  const raceList = beforeFs.find(
    (route) =>
      route.src === '^/race-list-data/[\\da-f]{20}\\.json$' &&
      route.headers?.['Cache-Control'] === IMMUTABLE_CACHE_CONTROL,
  );
  assert.ok(raceList, 'race-list-data cache route missing before filesystem handle');
  assert.deepEqual(
    beforeFs.filter((route) => route.continue === true && route.headers?.['Cache-Control']),
    VERCEL_CACHE_HEADER_ROUTES,
    'managed cache routes before filesystem should match the generator',
  );
});

test('merge keeps the race-list function region pin', async () => {
  const { mergeVercelConfig } = await import('../scripts/merge-vercel-redirects.mjs');
  const base = {
    functions: { 'api/race-list.js': { regions: ['arn1'] } },
    routes: [{ handle: 'filesystem' }],
  };
  const merged = mergeVercelConfig(base, [{ id: 'x', redirects: [{ source: '/old', destination: '/new' }], fallbackRoutes: [] }]);
  assert.deepEqual(merged.functions, { 'api/race-list.js': { regions: ['arn1'] } });
});

test('market filter keeps only that market redirects plus unscoped ones', async () => {
  const { filterConfigsForMarket } = await import('../scripts/merge-vercel-redirects.mjs');
  const configs = [
    { id: 'global', market: '', redirects: [{ source: '/a', destination: '/b' }], fallbackRoutes: [] },
    { id: 'de-only', market: 'de', redirects: [{ source: '/x', destination: '/y' }], fallbackRoutes: [{ src: '^/z$', destination: '/' }] },
    {
      id: 'merged',
      market: '',
      redirects: [
        { source: '/loppsidor/a/:path*', destination: '/loppsidor/b/:path*', market: 'se' },
        { source: '/lopsider/c/:path*', destination: '/lopsider/d/:path*', market: 'no' },
      ],
      fallbackRoutes: [],
    },
  ];
  const se = filterConfigsForMarket(configs, 'SE');
  assert.deepEqual(se.map((c) => c.id), ['global', 'merged']);
  assert.deepEqual(se.find((c) => c.id === 'merged').redirects.map((r) => r.market), ['se']);
  assert.equal(filterConfigsForMarket(configs, '').length, 3);
});

test('real config stays under the Vercel 2048 route limit for every market', async () => {
  const { filterConfigsForMarket } = await import('../scripts/merge-vercel-redirects.mjs');
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const all = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const markets = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config/deploy-markets.json'), 'utf8'));
  const codes = (Array.isArray(markets) ? markets : markets.markets ?? Object.keys(markets)).map((m) =>
    typeof m === 'string' ? m : m.marketCode ?? m.code,
  );
  assert.ok(codes.length > 0);
  for (const code of codes) {
    const merged = mergeVercelConfig(vercelJson, filterConfigsForMarket(all, code));
    const total = merged.routes.length + merged.redirects.length;
    assert.ok(total < 2048, `${code}: ${total} routes`);
  }
});

test('redirectToRoute rejects self path-star redirects that would 308 to the same path', () => {
  const redirect = {
    source: '/strony_biegow/example_slug/:path*',
    destination: '/strony_biegow/example_slug/:path*',
    permanent: true,
  };
  assert.equal(isSelfRedirect(redirect), true);
  assert.equal(redirectToRoute(redirect), null);
  const route = {
    src: '^/strony_biegow/example_slug(?:/(.*))?$',
    headers: { Location: '/strony_biegow/example_slug/$1' },
    status: 308,
  };
  assert.equal(isSelfRedirectRoute(route), true);
  const plain = { source: '/about', destination: '/about/', permanent: true };
  assert.equal(isSelfRedirect(plain), true);
  assert.equal(redirectToRoute(plain), null);
});

test('merge strips self-redirect routes even if stale entries existed in vercel.json', () => {
  const merged = mergeVercelConfig(
    { framework: 'astro', routes: [] },
    [
      {
        id: 'stale-self',
        redirects: [
          {
            source: '/strony_biegow/example_slug/:path*',
            destination: '/strony_biegow/example_slug/:path*',
            permanent: true,
          },
          { source: '/keep-old', destination: '/keep-new', permanent: true },
        ],
      },
    ],
  );
  assert.equal(merged.redirects.length, 1);
  assert.equal(merged.redirects[0].source, '/keep-old');
  assert.ok(merged.routes.every((route) => !isSelfRedirectRoute(route)));
});

test('committed vercel.json has zero redirect self-loops in redirects or pre-filesystem 308 routes', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const redirects = Array.isArray(vercelJson.redirects) ? vercelJson.redirects : [];
  for (const redirect of redirects) {
    assert.equal(
      isSelfRedirect(redirect),
      false,
      `self-loop redirect in vercel.json: ${redirect.source}`,
    );
  }
  const routes = Array.isArray(vercelJson.routes) ? vercelJson.routes : [];
  const fsIndex = routes.findIndex((route) => route && route.handle === 'filesystem');
  const beforeFs = fsIndex === -1 ? routes : routes.slice(0, fsIndex);
  for (const route of beforeFs) {
    assert.equal(
      isSelfRedirectRoute(route),
      false,
      `self-loop route in vercel.json: ${route.src}`,
    );
  }
});

test('sanitizeRedirects drops self-loops, collapses chains and drops cycles', () => {
  const out = sanitizeRedirects([
    { source: '/p/a/:path*', destination: '/p/a/:path*' },
    { source: '/p/self', destination: '/p/self/' },
    { source: '/p/b/:path*', destination: '/p/c/:path*' },
    { source: '/p/c/:path*', destination: '/p/d/:path*' },
    { source: '/p/x/:path*', destination: '/p/y/:path*' },
    { source: '/p/y/:path*', destination: '/p/x/:path*' },
    { source: '/p/m', destination: '/p/n/' },
    { source: '/p/m/:path*', destination: '/p/n/:path*' },
    { source: '/p/n/:path*', destination: '/cal/' },
    { source: '/keep', destination: '/elsewhere/' },
  ]);
  assert.deepEqual(out, [
    { source: '/p/b/:path*', destination: '/p/d/:path*' },
    { source: '/p/c/:path*', destination: '/p/d/:path*' },
    { source: '/p/m', destination: '/cal/' },
    { source: '/p/m/:path*', destination: '/cal/' },
    { source: '/p/n/:path*', destination: '/cal/' },
    { source: '/keep', destination: '/elsewhere/' },
  ]);
});

test('real redirect config has no self-loops, cycles or two-hop chains for any market', async () => {
  const { filterConfigsForMarket, vercelRedirectsFromConfigs } = await import('../scripts/merge-vercel-redirects.mjs');
  const all = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const markets = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config/deploy-markets.json'), 'utf8')).markets;
  const base = (value) => value.replace(/\/:path\*$/, '').replace(/\/+$/, '');
  for (const { marketCode } of markets) {
    const redirects = vercelRedirectsFromConfigs(filterConfigsForMarket(all, marketCode));
    const sources = new Set(redirects.map((redirect) => base(redirect.source)));
    for (const redirect of redirects) {
      assert.notEqual(base(redirect.source), base(redirect.destination), `${marketCode}: self-loop ${redirect.source}`);
      assert.ok(!sources.has(base(redirect.destination)), `${marketCode}: chain ${redirect.source} -> ${redirect.destination}`);
    }
  }
});

/** Location of the first pre-filesystem 308 route matching `urlPath`, or null (Vercel would serve or 404). */
function resolveRoute(routes, urlPath) {
  for (const route of routes) {
    if (route.handle === 'filesystem') break;
    if (!route.headers?.Location || ![301, 307, 308].includes(route.status)) continue;
    const match = new RegExp(route.src).exec(urlPath);
    if (match) return route.headers.Location.replace(/\$(\d)/g, (_, i) => match[Number(i)] ?? '');
  }
  return null;
}

function probePaths(redirect) {
  const base = redirect.source.replace(/\/:path\*$/, '').replace(/\/+$/, '');
  const paths = [base, `${base}/`];
  if (redirect.source.endsWith('/:path*')) paths.push(`${base}/sub/page/`);
  return paths;
}

test('compactRedirects drops covered exact entries and groups fixed-destination path-star redirects', () => {
  const out = compactRedirects([
    { source: '/p/a', destination: '/cal/x/', permanent: true },
    { source: '/p/a/', destination: '/cal/x/', permanent: true },
    { source: '/p/a/:path*', destination: '/cal/x/', permanent: true },
    { source: '/p/m/:path*', destination: '/p/n/:path*', permanent: true },
    { source: '/p/b/:path*', destination: '/cal/x/', permanent: true },
    { source: '/p/c', destination: '/cal/y/', permanent: true },
    { source: '/p/d/:path*', destination: '/cal/y/', permanent: true },
    { source: '/en/p/a/:path*', destination: '/en/cal/x/', permanent: true },
  ]);
  assert.deepEqual(out, [
    { source: '/p/:slug(a|b)/:path*', destination: '/cal/x/', permanent: true },
    { source: '/p/m/:path*', destination: '/p/n/:path*', permanent: true },
    { source: '/p/c', destination: '/cal/y/', permanent: true },
    { source: '/p/d/:path*', destination: '/cal/y/', permanent: true },
    { source: '/en/p/a/:path*', destination: '/en/cal/x/', permanent: true },
  ]);
  const route = redirectToRoute(out[0]);
  assert.equal(route.src, '^/p/(?:a|b)(?:/(.*))?$');
  for (const probe of ['/p/a', '/p/a/', '/p/b/x/y', '/p/b/']) {
    assert.equal(resolveRoute([route], probe), '/cal/x/', probe);
  }
  assert.equal(resolveRoute([route], '/p/ab/'), null);
  assert.equal(resolveRoute([route], '/p/'), null);
});

test('compacted real config 308s every unpublished and merged URL exactly like the full list, per market', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const all = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const markets = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config/deploy-markets.json'), 'utf8')).markets;
  let checked = 0;
  for (const { marketCode } of markets) {
    const configs = filterConfigsForMarket(all, marketCode);
    const full = vercelRedirectsFromConfigs(configs);
    const fullRoutes = full.map(redirectToRoute);
    const merged = mergeVercelConfig(vercelJson, configs);
    for (const redirect of full) {
      for (const probe of probePaths(redirect)) {
        const expected = resolveRoute(fullRoutes, probe);
        assert.ok(expected, `${marketCode}: reference does not redirect ${probe}`);
        assert.equal(resolveRoute(merged.routes, probe), expected, `${marketCode}: ${probe}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 1000, `only ${checked} probes`);
});

test('every PL unpublished race keeps a native and /en/ 308 after compaction', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const all = loadRedirectConfigs(path.join(repoRoot, 'config/redirects'));
  const pl = all.find((config) => config.id === 'pl-unpublished');
  const merged = mergeVercelConfig(vercelJson, filterConfigsForMarket(all, 'pl'));
  const sources = pl.redirects.filter((redirect) => redirect.source.endsWith('/:path*'));
  assert.ok(sources.some((redirect) => redirect.source.startsWith('/en/race-pages/')));
  assert.ok(sources.some((redirect) => redirect.source.startsWith('/strony_biegow/')));
  for (const redirect of sources) {
    const base = redirect.source.replace(/\/:path\*$/, '');
    assert.ok(resolveRoute(merged.routes, `${base}/`), `no 308 for ${base}/`);
  }
});
