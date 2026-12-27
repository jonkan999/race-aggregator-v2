# Race Aggregator v2 Architecture

## Mission

Race Aggregator v2 replaces the legacy static Jinja site with an SEO-first Astro application optimized for:

1. Search visibility and crawlability
2. Infrastructure cost efficiency
3. Client-side speed
4. Extensibility across countries and languages

## Source of Truth

- UI copy: `data/countries/{code}/index.yaml`
- English copy: `data/countries/{code}/merged_index_int.yaml`
- Training-plan payloads: `data/countries/{code}/json/training_plans_processed_{locale}.json`
- Collector-owned source of truth: `race-collector-v2/data/countries/{code}/`; this repo consumes synced mirrors for launched or launch-ready markets
- Production deployment registry: `config/deploy-markets.json`
- Newsletter popup copy: `newsletter_popup` in the same per-country YAML files
- Canonical race data: Supabase
- Translated race-detail content such as `description`, `additional`, and `course_highlights`: `public.race_translations`
- Race pages render `additional` as paragraphs plus unordered and ordered lists in both the native locale and English. Blank lines separate paragraphs, list markers become real `<ul>` / `<ol>` items, and single newlines inside a paragraph stay visible. The text is interpolated, not injected as HTML.
- Anonymous race submissions: `public.race_submissions` + Storage bucket `race-submissions`
- Newsletter popup events and subscriptions: `crm` schema in Supabase via RPC writes
- Race-detail page views for homepage trending: `crm.race_detail_page_views` via RPC writes
- Build-time race-list snapshot: temporary JSON under `.cache/race-list-build-snapshots/` generated once per country for each build
- Build fallback data: `data/countries/{code}/final_races*.json`
- Map pins: `public/markers-{country}.json` (includes `race_dates[]` plus a first-date `race_date` fallback so the map can apply the same any-date window as the list)
- Mapbox GL is not part of the initial race-page or calendar JavaScript. Race pages render a fixed-size placeholder and load Mapbox on click. Calendar pages load Mapbox and `markers-{country}.json` only when the map pane is shown (desktop map open, or the mobile map toggle). The placeholder uses the same box as the live map so activation does not shift layout.
- Neighbor-market SEO graph: [`config/neighbor-markets.json`](config/neighbor-markets.json)
- List/browse Mapbox center/zoom overlays: [`config/map-defaults.json`](config/map-defaults.json) (wins over YAML `mapbox_center` / `mapbox_zoom`)

## Race List Contract

- The default race list page is pre-rendered at build time through `getRaceListFirstPageSnapshot`.
- `npm run build` must fetch race-list rows from Supabase at most once per country, write a temporary local snapshot, and force the rest of the build to reuse that snapshot.
- The snapshot export may merge derived 30-day race-detail page-view rankings into the same local snapshot, but it must still do that aggregation once per country during the export step rather than from route files.
- `npm run build` should also regenerate the active market's static `public/markers-{country}.json` from that same temporary snapshot before Astro copies public assets, so deploys do not need a second Supabase read or a separately committed marker refresh.
- `npm run build` should also rebuild missing browse SEO cache entries from that same temporary snapshot before Astro renders the static browse routes.
- Build-time snapshot should prefer the temporary build snapshot when present, otherwise fall back to Supabase, otherwise local JSON.
- Page 2 and any filtered state on the main calendar should use one browser-side Supabase RPC call to `get_races_list_page`.
- Race-list island props carry the list-card field contract only: description excerpts of 200 characters, and no collector-only payload keys. The first page of race cards stays in the HTML for the interactive island. A visible link index below the island uses `content-visibility: auto`. City and leaf scopes list every race. Country and county/region pages link to their child scopes, with counts, plus at most 150 upcoming races. Every published race is still linked from at least one scope.
- Neighbour, city, and category pages do not embed the whole filtered set in the island. Sets larger than 100 KB of slim JSON are written to content-hashed `/race-list-data/{hash}.json` during the build and fetched only when the visitor paginates or changes filters. Smaller sets stay inline so a filter does not need a second request.
- `npm run build` fails if any generated HTML file is larger than 1.5 MB uncompressed (`scripts/check-html-size-budget.mjs`). That keeps every page under Googlebot's 2 MB fetch.
- `npm run build` fails if a race page whose displayed date is estimated contains an Event (including SportsEvent), or if any Event on a race page lacks `eventStatus` (`scripts/check-event-schema.mjs`). Confirmed, cancelled, and postponed editions keep an Event. Offers are emitted only from a real price or registration URL.
- `npm run build` also fails unless every calendar scope's race ids appear as visible `<a href>` links in that page's HTML (`scripts/check-calendar-scope-links.mjs`).
- `npm run build` fails when two indexable calendar pages in the same locale have race-slug sets with Jaccard similarity of at least 0.9 (`scripts/check-duplicate-race-lists.mjs`), unless one canonicalises or 308-redirects to the other, or the pair is listed in `config/duplicate-race-list-allowlist.json`. Native and English translations of one page are not compared.
- The list route should preserve legacy CSS compatibility via `src/layouts/RaceListLayout.astro` and `src/styles/legacy/`.

## Data and Key Boundaries

- Browser code may use `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Secret or service-role keys are only for seed scripts, marker export, and one-time build snapshot export.
- Newsletter popups must stay inside the same browser-key boundary: anonymous capture goes through the publishable client and RPC/table boundaries only, including funnel metrics such as eligible sessions, impressions, dismissals, subscriptions, and any future serving-variant analysis.
- Race-detail page-view tracking must stay inside that same browser-key boundary: detail pages record views through a publishable-key RPC, while deployment-time ranking export reads aggregated counts with a server-side key.
- Public add-race submissions must work with the browser publishable key only; do not require login as part of the submission flow.
- Map pins must remain static JSON, not live list-query output.
- Static generation must not fan out repeated live Supabase reads per route. Any large build-time read should be exported once and reused locally for the rest of the build.

## SEO Guardrails

- No indexable route ships without a defined canonical pattern, YAML-driven metadata strategy, and schema contract.
- Use route-specific schema types such as `ItemList`, `Event`, and `BreadcrumbList` where appropriate.
- Critical content for SEO landing pages should be present server-side before hydration.
- Browse landing pages may use cached SEO copy from `data/countries/{code}/seo_content_cache*.json` for the meta description and intro paragraph, but must always have a deterministic fallback so builds do not depend on live AI generation.
- Calendar and browse list titles are not taken from that cache. One composer (`renderListHeading`) builds the `<title>` and H1 for every list scope (country, region, city, category, month, neighbor, and the race-type combinations), native and English. The pattern is keyword, locative place, year or year range, race count, then the brand. Per-market words live in `config/list-heading.json`. The count is the same total the page renders; counts under 3 are omitted. The brand is omitted when the title would pass 60 characters. The H1 is the keyword and place, so it is not the title. `scripts/check-list-headings.mjs` fails the build on duplicate list titles or H1s, and on titles over 70 characters.
- SEO cache generation should cover county, city, month, race type, category, and valid race type + category pages in both native and English where English content exists.
- Cached copy should stay timeless and reusable; avoid year-specific language and avoid making claims that only hold for a single snapshot moment.
- Deterministic browse fallback copy should be YAML-driven per market under `seo_templates.browse_page_templates`, so the generator and page-level fallback share the same content source.
- Inflected markets fill `{label_in}`, `{label_near}` and `{market_in}` from collector `place_forms.yaml`. A missing locative is a dash label (`— Name`). Homepage titles do not append the nominative when the title already ends with the locative (`w Polsce`, `Eestis`). City slug changes ship as 308s in `config/redirects/`.
- SEO cache rebuilds should be self-healing: prune obsolete keys, rewrite all current aliases, and prefer fresh generated copy when available while falling back to the market’s current native/English templates.
- Browse indexability rules should also be YAML-driven per market under `browse_seo_indexing`, so canonical subsets and thresholds can be tuned without route-code edits.
- Browse distance categories should match `distance_m` first, then collector fallbacks (`distances`, keywords, verbose labels, and explicit km/marathon cues in names). Do not leave the category hub empty when `distance_m` is stubbed.
- Browse SEO should distinguish between the full filter taxonomy and the smaller canonical indexable SEO surface. Use the matrix in [`docs/browse-seo-matrix.md`](./docs/browse-seo-matrix.md) for which category labels, race types, and combinations should actually be indexed.
- Avoid canonical duplication across equivalent intents such as `10 km` vs `Millopp` or distance-style labels that duplicate race-type intent such as `Backyard Ultra`.
- Category labels that share a canonical distance key and kilometre range collapse to one indexable page. The survivor is the market-language label (`Halvmaraton`, `Maraton` on Norway). The other native slug, including each generated race-type combination, is a 308 in `config/redirects/`. English keeps its own single slug and hreflangs to that native page. Internal links that still name the retired slug resolve to the survivor.
- Browse month hubs sort in calendar order (`01`–`12`), not by race count.
- `sitemap.xml` is a sitemap index. Child sitemaps are native races, native calendars and browse, English, and other static pages. Race `lastmod` is the collector `content_changed_at` when that field is present, otherwise the later of `created_date` and `supplied_at`. It is not the build time and not the Supabase seed `updated_at`. Race pages whose displayed edition has already ended stay out of the sitemap; the pages themselves stay published. `robots.txt` points at the index.
- Calendar hreflang pairs are reciprocal. Native and English calendar URLs point at each other by stable key (raw county, month number, city label, race-type key, category identity), not by copying the native slug under `/en/`. When the other language does not generate that page, omit the alternate. Do not point it at the calendar root. Synonym categories are one native URL, so Norway `halvmaraton` hreflangs with English `half-marathon`. `x-default` stays on the native URL. Hreflang targets the canonical 200 URL, never a redirect source such as `/lobekalender/kobenhavn` or `/terminliste/alle-fylker/marathon`.

## Market Expansion

- Public deployment is one market per domain: native pages belong at `/`, and bilingual markets also publish an English mirror at `/en/`. Markets with `primary_language: en` in `index.yaml` are native-English only (no `/en/` mirror, no `sitemap-en.xml`, self-referencing `hreflang` such as `en-GB` plus `x-default`).
- The active production market is selected with `MARKET_CODE`; local development should follow the same route shape as production.
- Production deploy automation should build one isolated Vercel job per enabled market so generated route wrappers and `.vercel` state never leak between markets.
- GitHub Actions should treat market deploys as independent siblings rather than an all-or-nothing rollout; one market failure must not cancel the others.
- Pull requests to `main` run unit tests and `npm run build` for Sweden and Poland (`.github/workflows/pr-checks.yml`). Those builds do not receive Supabase or Vercel credentials, so they use the committed JSON fallback, and they do not deploy.
- Native auxiliary slugs should come from market YAML, not Sweden-seed filenames. Generate market-specific wrapper routes at dev/build time so each market can own native paths without duplicating page implementations.
- Lithuania race-detail URLs are ASCII `/begimo_puslapiai/{domain}/`. The Unicode `/bėgimo_puslapiai/:path*` path is a one-off 308 in `config/redirects/lt-begimo-puslapiai.json`, merged into `vercel.json` at build/deploy, not generated by `generate-market-routes.mjs`.
- Denmark race-detail URLs are ASCII `/lobsider/{domain}/`. The live county slug `/lobekalender/kobenhavn/:path*` is a one-off 308 to `/lobekalender/hovedstaden/:path*` in `config/redirects/dk-kobenhavn.json` (GeoJSON/county key is Hovedstaden).
- Netherlands race-detail URLs are ASCII `/looppaginas/{domain}/`. Live listing is `/hardloopkalender/`, cities `/hardloopkalender/steden/`, English `/en/race-calendar/` and `/en/race-pages/`. Fryslân county URLs stay ASCII `/hardloopkalender/fryslan`. Apex-only (`www.hardlooplijst.nl` 404s on live).
- If a template-era alias route remains reachable for compatibility, it should canonicalize to the market-owned slug and emit `noindex`.
- Canonical neighboring-country browse pages belong at `/neighbors/` and `/neighbors/{country}/`, with English equivalents under `/en/neighbors/`.
- Neighbor-country **SEO cards** (browse overview and `/neighbors/`) come from [`config/neighbor-markets.json`](config/neighbor-markets.json), filtered to enabled markets in [`config/deploy-markets.json`](config/deploy-markets.json). They link to each sibling market's production race-list URL. Do not derive that list only from `origin_country` on race rows — collector neighbor snapshots are optional and often empty (DK/SE).
- The **interactive** neighbor filter on the main calendar is the map `.neighboring-countries-control` overlay: domestic races stay visible, and checking a neighbor includes that origin on both the map and the list (`p_neighbor_countries` on `get_races_list_page`). Default remains domestic-only.
- The county `<select>` neighbor optgroup **navigates** to `/neighbors/` or `/neighbors/{code}/` when the host snapshot has those foreign rows, otherwise to the sibling market's production race-list URL. It does not replace the map overlay with a foreign-only in-place filter.
- Local `/neighbors/{code}/` pages still list foreign races from the host snapshot when those rows exist. Map/list overlay options come from configured live neighbors plus any extra `origin_country` values in the snapshot, so the controls stay visible even when DK/SE snapshots are currently domestic-only.
- Neighbor race payloads belong in collector-owned `final_races_w_neighbors.json` / `_int.json` (English neighbor races within `neighbor_distance_threshold_km` of host cities, tagged with `origin_country`). Aggregator does not invent that distance filter. Empty DK/SE neighbor files need a **race-collector-v2** re-output + sync before those overlays have races to show.
- New markets should be prepared in `race-collector-v2`, synced into this repo only when launch-ready, then seeded and exported here.
- New markets should automatically participate in the one-snapshot-per-country build flow. Do not add market-specific direct Supabase reads inside route files.
- Only markets listed in `config/deploy-markets.json` should be deployed automatically; do not treat every folder under `data/countries/` as launch-ready.
- Google Funding Choices + AdSense load only when the active market has `googleAdsEnabled: true` in `config/deploy-markets.json`. Do not inject those scripts for other markets.
- Neighbor-market **race-detail** linking should resolve to the neighboring market's English site, using that market's own YAML-driven site configuration rather than a country-prefixed path on the current host.
- Static race-detail routes should be generated only for domestic races in the current market snapshot. Foreign races shown in neighboring-country views should link to the origin market's English detail route when that market is configured locally.
- Market-aware routing should discover eligible markets from `data/countries/{code}/index.yaml` so adding a new country folder expands the route graph without hardcoded country logic.
- Any change to list behavior, routing, or schema should be reflected in [`PRD.md`](./PRD.md).
