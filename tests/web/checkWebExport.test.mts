import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, relative, resolve} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {CatalogHomeResponse, MovieSummary, MovieTitleResponse, ShowResponse, ShowSummary} from '@/core/domain/catalog';
import type {GoldenResponse, RoutesManifest} from '../../scripts/check-web-export.mts';

const require = createRequire(import.meta.url);
const {CLIENT_ONLY_MESSAGE, FIXTURE_FLAG, FIXTURE_STUB}: typeof import('../../scripts/metro/serverBundles.mts') = require('../../scripts/metro/serverBundles.mts');

const checker = import('../../scripts/check-web-export.mts');
const ROOT = resolve(import.meta.dirname, '../..');

function scratch(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'yify-web-export-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  return directory;
}

function write(file: string, contents: string): void {
  mkdirSync(join(file, '..'), {recursive: true});
  writeFileSync(file, contents);
}

function rootRelative(file: string): string {
  return relative(ROOT, file).split('\\').join('/');
}

const TITLE_HTML = [
  '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/>',
  '<title>The Matrix (1999) — trailer, cast &amp; where to watch | Yify</title>',
  '<meta name="description" content="Set in the 22nd century &#x27;quoted&#x27;"/>',
  '<meta property="og:image" content="https://image.tmdb.org/t/p/w1280/a.jpg"/>',
  '<meta name="robots" content="noindex, nofollow"/>',
  '<link rel="canonical" href="https://yify.expo.app/title/movie/603-the-matrix"/>',
  '<link rel="preload stylesheet" href="/a.css"/>',
  '</head><body><div id="root"><main id="main">The Matrix</main></div>',
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Movie","name":"The \\u003cMatrix"}</script>',
  '<meta name="robots" content="index"/>',
  '<script id="_R_">globalThis.__EXPO_ROUTER_LOADER_DATA__ = JSON.parse("{\\"/title/tv/1399-game-of-thrones/index\\":{\\"title\\":null}}");</script>',
  '</body></html>',
].join('');

test('route patterns drop group segments, index routes and queries', async () => {
  const {routePattern} = await checker;
  assert.equal(routePattern('/(tabs)/(home)/index'), '/');
  assert.equal(routePattern('/(tabs)/(home)/title/tv/[id]/index'), '/title/tv/[id]');
  assert.equal(routePattern('/(tabs)/(search)/search'), '/search');
  assert.equal(routePattern('/(tabs)/(library)/library/watched?tab=insights'), '/library/watched');
  assert.equal(routePattern('/api/v2/title/[type]/[id]/season/[season]'), '/api/v2/title/[type]/[id]/season/[season]');
  assert.equal(routePattern('/sitemap.xml'), '/sitemap.xml');
});

test('the route manifest check names every missing HTML and API route and every removed route still served', async () => {
  const {MANIFEST_API_ROUTES, MANIFEST_HTML_ROUTES, REMOVED_ROUTES, missingRoutes, removedRoutes} = await checker;
  const complete = {
    htmlRoutes: [
      {page: '/(tabs)/(home)/index'},
      {page: '/(tabs)/(search)/search'},
      {page: '/(tabs)/(library)/library/index'},
      {page: '/(tabs)/(you)/you'},
      {page: '/(tabs)/(you)/plus'},
      {page: '/(tabs)/(you)/settings/browse'},
      {page: '/(tabs)/(home,search,library,you)/anime'},
      {page: '/(tabs)/(home)/shows'},
      {page: '/(tabs)/(home)/title/movie/[id]'},
      {page: '/(tabs)/(library)/title/tv/[id]/index'},
      {page: '/(tabs)/(search)/title/tv/[id]/season/[season]'},
    ],
    apiRoutes: MANIFEST_API_ROUTES.map((page) => ({page})),
  };
  assert.deepEqual(missingRoutes(complete), {html: [], api: []});
  assert.deepEqual(removedRoutes(complete), []);
  assert.equal(MANIFEST_HTML_ROUTES.length, 11);
  assert.ok(MANIFEST_HTML_ROUTES.includes('/anime'));
  assert.ok(MANIFEST_HTML_ROUTES.includes('/shows'));
  assert.deepEqual(MANIFEST_API_ROUTES.filter((route) => route.startsWith('/api/v2/')), [
    '/api/v2/home', '/api/v2/discover', '/api/v2/search', '/api/v2/shows', '/api/v2/providers', '/api/v2/regions', '/api/v2/geo', '/api/v2/health',
    '/api/v2/title/[type]/[id]', '/api/v2/title/[type]/[id]/releases', '/api/v2/title/[type]/[id]/season/[season]',
    '/api/v2/availability', '/api/v2/find', '/api/v2/find/[imdbId]', '/api/v2/facts', '/api/v2/img/[size]/[file]', '/api/v2/anime', '/api/v2/anime/access',
  ]);
  assert.deepEqual(REMOVED_ROUTES, ['/person/[id]', '/api/v2/genres', '/api/v2/person/[id]']);
  const stale = {htmlRoutes: [...complete.htmlRoutes, {page: '/(tabs)/(home)/person/[id]'}], apiRoutes: [...complete.apiRoutes, {page: '/api/v2/genres'}]};
  assert.deepEqual(removedRoutes(stale), ['/person/[id]', '/api/v2/genres']);
  const partial = {htmlRoutes: complete.htmlRoutes.slice(1), apiRoutes: complete.apiRoutes.filter((route) => route.page !== '/sitemap.xml')};
  assert.deepEqual(missingRoutes(partial), {html: ['/'], api: ['/sitemap.xml']});
  assert.deepEqual(missingRoutes({}).html, MANIFEST_HTML_ROUTES);
});

test('the page expectations come from the committed fixtures: prerendered templates with v1\'s share card, client not-found pages and static sitemaps', async () => {
  const {BROWSER_PAGES, BROWSER_WIDTHS, CANONICAL_REPLACEMENTS, CLIENT_NOT_FOUND_PATHS, MOVIE_DOCUMENT_TITLE, NOINDEX_PAGES, SERVER_NOT_FOUND_PATHS, SHARE_CARD, STATIC_SITEMAP_URLS, TEMPLATE_PAGES, TITLED_PATHS} = await checker;
  assert.deepEqual(TEMPLATE_PAGES.map((page) => [page.path, page.title, page.tab]), [
    ['/title/movie/38698-the-matrix-resurrections', 'Movie | Yify', true],
    ['/title/tv/910001', 'TV series | Yify', true],
    ['/title/tv/910001/season/2', 'Season | Yify', true],
    ['/movie/abc', 'Opening link | Yify', false],
    ['/show/abc', 'Opening link | Yify', false],
  ]);
  assert.deepEqual(SHARE_CARD, {
    title: 'Yify — Movie Discovery App for the Web',
    description: 'Discover popular and newly added movies, explore trailers and ratings, and find where to watch. Keep your favorites in a personal watchlist.',
    image: 'https://yify.expo.app/og-card.png',
    width: '1200',
    height: '630',
    alt: 'Yify — movie discovery app',
  });
  assert.equal(MOVIE_DOCUMENT_TITLE, 'The Matrix Resurrections (2021) — trailer, cast & where to watch | Yify');
  assert.deepEqual(NOINDEX_PAGES.map((page) => [page.path, page.robots]), [
    ['/title/movie/38698-the-matrix-resurrections', 'noindex, nofollow'],
    ['/title/movie/38698', 'noindex, nofollow'],
    ['/title/tv/910001', 'noindex, nofollow'],
    ['/title/tv/910001-lantern-street', 'noindex, nofollow'],
    ['/title/tv/910001/season/2', 'noindex, nofollow'],
    ['/title/tv/910001/season/0', 'noindex, nofollow'],
    ['/title/tv/9100002', 'noindex, nofollow'],
    ['/shows', 'noindex, follow'],
    ['/anime', 'noindex, nofollow'],
  ]);
  assert.deepEqual(CANONICAL_REPLACEMENTS, [
    {path: '/title/movie/38698', url: '/title/movie/38698-the-matrix-resurrections'},
    {path: '/title/movie/38698-matrix?ref=share', url: '/title/movie/38698-the-matrix-resurrections?ref=share'},
  ]);
  assert.deepEqual(CLIENT_NOT_FOUND_PATHS[0], {
    path: '/title/movie/999999', template: 'Movie | Yify', title: 'Yify', heading: "Couldn't load this movie", text: 'This movie is no longer available in the catalog.',
  });
  assert.deepEqual(CLIENT_NOT_FOUND_PATHS.find((row) => row.path === '/title/tv/9999999'), {
    path: '/title/tv/9999999', template: 'TV series | Yify', title: 'Series — Yify', heading: 'Series not found', text: 'This series is not listed in the catalog. Browse other shows or try again.',
  });
  assert.deepEqual(SERVER_NOT_FOUND_PATHS, ['/person/6384-keanu-reeves', '/no-such-page', '/_expo/loaders/title/movie/38698', '/_expo/loaders/title/movie/999999']);
  assert.deepEqual(STATIC_SITEMAP_URLS, ['/', '/guide.html', '/privacy.html', '/terms.html', '/support.html'].map((path) => `https://yify.expo.app${path}`));
  assert.deepEqual(BROWSER_WIDTHS, [1280, 390]);
  assert.deepEqual(BROWSER_PAGES.map((page) => page.path), [
    '/', '/search', '/title/movie/38698-the-matrix-resurrections', '/title/tv/910001', '/title/tv/910001/season/2', '/title/tv/9100002', '/shows', '/library', '/you',
  ]);
  assert.equal(BROWSER_PAGES.some((page) => 'jsonLd' in page), false);
  assert.deepEqual(BROWSER_PAGES.filter((page) => page.texts).map((page) => [page.path, page.texts]), [
    ['/title/movie/38698-the-matrix-resurrections', ['Available qualities']],
    ['/title/tv/9100002', ['Episode releases unavailable', 'Episode releases couldn’t load']],
    ['/shows', ['Latest S01E05']],
  ]);
  assert.deepEqual(TITLED_PATHS, [
    {path: '/title/tv/910001/season/2', title: 'Season | Yify'},
    {path: '/movie/abc', title: 'Opening link | Yify'},
    {path: '/show/abc', title: 'Opening link | Yify'},
    {path: '/no-such-page', title: 'Yify'},
  ]);
});

test('the notice targets tap a movie quality, the Download pill and a season episode, and expect v1 copy with v1 fields, capitalised as v1 showed them', async () => {
  const {NOTICE_COPY, NOTICE_TARGETS, NOTICE_TITLE, capitalized, episodeCode, latestLabel, releaseCardLabel, releaseLabel} = await checker;
  assert.equal(NOTICE_TITLE, "Downloads aren't available");
  assert.equal(NOTICE_COPY.at(-1), 'Got it');
  assert.equal(JSON.stringify(NOTICE_COPY).match(/torrent|magnet/i), null);
  assert.deepEqual(NOTICE_TARGETS, [
    {path: '/title/movie/38698-the-matrix-resurrections', selector: '[role="button"][aria-label="720p bluray · x264, 1.33 GB"]', texts: ['720p', 'Bluray · X264']},
    {path: '/title/movie/38698-the-matrix-resurrections', name: 'download', selector: '[role="button"][aria-label="Download"]', texts: ['720p', 'Bluray · X264']},
    {path: '/title/tv/910001/season/2', selector: '[role="button"][aria-label^="S02E02. "]', texts: ['S02E02', 'Episode']},
  ]);
  assert.equal(capitalized('web · x265'), 'Web · X265');
  assert.equal(capitalized('episode'), 'Episode');
  assert.equal(releaseLabel({type: ' ', codec: ''}), 'Release');
  assert.equal(releaseCardLabel({quality: '2160p', type: 'web', codec: 'x265', size: '6.6 GB'}), '2160p web · x265, 6.6 GB');
  assert.equal(episodeCode({season: 0, episode: 0}), 'Release');
  assert.equal(latestLabel({latestEpisode: {season: 3, episode: 12}}), 'Latest S03E12');
  assert.equal(latestLabel({latestEpisode: {season: 0, episode: 0}}), 'New releases');
});

test('every show on screen must be looked up, and a show looked up without reaching the screen is found', async () => {
  const {decorationVerdict, findRequestKeys, offScreenLookups} = await checker;
  const origin = 'http://127.0.0.1:9';
  assert.deepEqual(findRequestKeys([`${origin}/api/v2/find/tt9100001`, `${origin}/api/v2/find/tt9100001`, `${origin}/api/v2/shows?page=1`, `${origin}/api/v2/find/tt0944947`]), ['tv:9100001', 'tv:944947']);
  assert.deepEqual(findRequestKeys([`${origin}/api/v2/find?ids=tt0944947,tt9100001,tt9100002`, `${origin}/api/v2/find/tt9100003`, `${origin}/api/v2/find?ids=tt9100002`,
    `${origin}/api/v2/finder?ids=tt9100004`, `${origin}/api/v2/shows?ids=tt9100005`, `${origin}/api/v2/find?ids=`]), ['tv:944947', 'tv:9100001', 'tv:9100002', 'tv:9100003']);
  const cards = [{key: 'tv:1', state: 'visible'}, {key: 'tv:2', state: 'edge'}, {key: 'tv:3', state: 'hidden'}];
  assert.deepEqual(decorationVerdict(cards, ['tv:1'], 'x'), []);
  assert.deepEqual(decorationVerdict(cards, ['tv:1', 'tv:2', 'tv:3'], 'x'), []);
  assert.deepEqual(decorationVerdict(cards, [], 'x'), ['x: tv:1 was on screen but never looked up']);
  const scrolled = [{key: 'tv:1', state: 'hidden'}, {key: 'tv:2', state: 'visible'}, {key: 'tv:3', state: 'visible'}];
  assert.deepEqual(offScreenLookups([cards, scrolled], ['tv:1', 'tv:2', 'tv:3']), []);
  assert.deepEqual(offScreenLookups([cards], ['tv:1', 'tv:3', 'tv:9']), ['tv:3', 'tv:9']);
});

test('Shows paging is read from the page numbers the grid requested, and covers every fixture page and show', async () => {
  const {FIXTURE_SHOW_KEYS, FIXTURE_SHOW_PAGE_NUMBERS, showsPagesRequested} = await checker;
  const origin = 'http://127.0.0.1:9';
  assert.deepEqual(showsPagesRequested([`${origin}/api/v2/shows?page=2`, `${origin}/api/v2/shows?page=1`, `${origin}/api/v2/shows?page=2`, `${origin}/api/v2/find/tt9100001`, `${origin}/shows`]), [1, 2]);
  assert.deepEqual(showsPagesRequested([`${origin}/api/v2/shows`]), [1]);
  assert.deepEqual(FIXTURE_SHOW_PAGE_NUMBERS, [1, 2]);
  assert.deepEqual(FIXTURE_SHOW_KEYS, ['tv:9100001', 'tv:9100002', 'tv:9100003', 'tv:9100004', 'tv:9100005', 'tv:9100006', 'tv:910001']);
});

test('the legacy rows answer the v1 paths with one 301 each, and malformed ids reach the client resolver', async () => {
  const {CLIENT_LEGACY_ROWS, LEGACY_REDIRECT_ROWS} = await checker;
  assert.deepEqual(LEGACY_REDIRECT_ROWS.map((row) => [row.path, row.location, row.status]), [
    ['/movie/38698', '/title/movie/38698-the-matrix-resurrections', 200],
    ['/movie/999999', '/title/movie/999999', 200],
    ['/show/0069658', '/title/tv/69658', 200],
    ['/show/0910001', '/title/tv/910001', 200],
    ['/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc', '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc', 200],
    ['/movies?query=the%20matrix&genre=sci-fi&minimum_rating=7.4&sort_by=rating&quality=1080p&focus=search', '/search?q=the%20matrix&genre=sci-fi&quality=1080p&rating=7&sort=rating', 200],
  ]);
  assert.equal(LEGACY_REDIRECT_ROWS.some((row) => row.path.startsWith('/shows')), false);
  assert.deepEqual(LEGACY_REDIRECT_ROWS.filter((row) => row.text).map((row) => [row.path, row.text]), [
    ['/movie/999999', 'This movie is no longer available in the catalog.'],
    ['/show/0069658', 'This series is not listed in the catalog. Browse other shows or try again.'],
  ]);
  assert.deepEqual(CLIENT_LEGACY_ROWS.map((row) => row.path), ['/movie/abc', '/show/abc']);
});

test('page headers merge the global headers with every matching rule in order, as the server resolves them', async () => {
  const {resolvePageHeaders} = await checker;
  const manifest = {
    headers: {'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "frame-ancestors 'none'"},
    pageHeaders: [
      {namedRegex: '^(?:/(?<path>.+?))?(?:/)?$', headers: {'Cache-Control': 'public, max-age=0, s-maxage=600'}},
      {namedRegex: '^/title/movie/(?<id>[^/]+?)(?:/)?$', headers: {'X-Robots-Tag': 'noindex'}},
      {namedRegex: '^/title/movie/1(?:/)?$', headers: {'x-robots-tag': 'noindex, nofollow', 'Cache-Control': null}},
    ],
  };
  assert.deepEqual(resolvePageHeaders(manifest, '/'), {'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'none'", 'cache-control': 'public, max-age=0, s-maxage=600'});
  assert.equal(resolvePageHeaders(manifest, '/title/movie/603-the-matrix')['x-robots-tag'], 'noindex');
  assert.equal(resolvePageHeaders(manifest, '/title/movie/1')['x-robots-tag'], 'noindex, nofollow');
  assert.equal(resolvePageHeaders(manifest, '/title/movie/1')['cache-control'], 'public, max-age=0, s-maxage=600');
  assert.deepEqual(resolvePageHeaders({}, '/'), {});
});

test('Cache-Control compares as a set of directives, in any order and case', async () => {
  const {cacheDirectives, sameCacheControl} = await checker;
  assert.deepEqual(cacheDirectives('public, max-age=0, s-maxage=600, stale-while-revalidate=600'), ['max-age=0', 'public', 's-maxage=600', 'stale-while-revalidate=600']);
  assert.equal(sameCacheControl('s-maxage=600, public, stale-while-revalidate=600, max-age=0', 'public, max-age=0, s-maxage=600, stale-while-revalidate=600'), true);
  assert.equal(sameCacheControl('PUBLIC,MAX-AGE=0,S-MAXAGE=600,STALE-WHILE-REVALIDATE=600', 'public, max-age=0, s-maxage=600, stale-while-revalidate=600'), true);
  assert.equal(sameCacheControl('public, s-maxage=600', 'public, max-age=0, s-maxage=600, stale-while-revalidate=600'), false);
  assert.equal(sameCacheControl(null, 'public'), false);
});

test('every page response carries CSP, the report-only CSP, nosniff, referrer-policy and permissions-policy', async () => {
  const {securityHeaderFailures} = await checker;
  const complete: Record<string, string | undefined> = {
    'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    'content-security-policy-report-only': "default-src 'self'; report-uri https://example.ingest.us.sentry.io/api/1/security/",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  };
  assert.deepEqual(securityHeaderFailures('/', (name) => complete[name]), []);
  const missing: Record<string, string | undefined> = {...complete, 'permissions-policy': 'camera=()', 'content-security-policy-report-only': undefined};
  assert.deepEqual(securityHeaderFailures('/', (name) => missing[name]), [
    '/: content-security-policy-report-only is absent',
    '/: permissions-policy is camera=(), expected camera=(), microphone=(), geolocation=()',
  ]);
  assert.match(securityHeaderFailures('/x', () => undefined)[0], /^\/x: content-security-policy lacks frame-ancestors 'none' \(absent\)$/);
});

test('a static export fails on a rendering mode, a loader, a page without its file, a second copy of a URL or a missing middleware', async (t) => {
  const {staticExportFailures, titleFailures} = await checker;
  const directory = scratch(t);
  const server = join(directory, 'server');
  for (const file of ['(tabs)/(home)/shows.html', '(tabs)/(home)/index.html', '+not-found.html']) write(join(server, file), '<html><head><title>Yify</title></head><body></body></html>');
  const route = (file: string, page: string) => ({file, page, namedRegex: '^/x$', routeKeys: {}});
  const good = {
    htmlRoutes: [route('./(tabs)/(home,search)/shows.tsx', '/(tabs)/(home)/shows'), route('./(tabs)/(home)/index.tsx', '/(tabs)/(home)/index')],
    notFoundRoutes: [route('./+not-found.tsx', '/+not-found')],
    middleware: {file: '_expo/functions/+middleware.js'},
  };
  assert.deepEqual(staticExportFailures(good, server), []);
  assert.deepEqual(staticExportFailures({...good, rendering: {mode: 'ssr'}}, server), ['routes.json: routes.json renders pages per request (rendering mode ssr)']);
  assert.deepEqual(staticExportFailures({...good, middleware: undefined}, server), ['routes.json: the legacy redirect middleware is missing']);
  const copies = {...good, htmlRoutes: [route('./(tabs)/(home,search)/shows.tsx', '/(tabs)/(search)/shows'), ...good.htmlRoutes]};
  write(join(server, '(tabs)/(search)/shows.html'), '<title>Yify</title>');
  assert.deepEqual(staticExportFailures(copies, server), [
    'routes.json: /shows has 2 htmlRoutes (/(tabs)/(search)/shows, /(tabs)/(home)/shows); finalize keeps only the copy the client hydrates',
    'routes.json: /(tabs)/(search)/shows is not the grouped copy the client hydrates',
  ]);
  const loader = {...good, htmlRoutes: [{...good.htmlRoutes[0], loader: '_expo/loaders/shows.js'}, good.htmlRoutes[1]]};
  assert.deepEqual(staticExportFailures(loader, server), ['routes.json: /(tabs)/(home)/shows has a loader, which runs per request']);
  assert.deepEqual(titleFailures(directory), []);
  write(join(directory, 'client/guide.html'), '<html><head></head></html>');
  write(join(server, 'movies.html'), '<title></title>');
  assert.equal(titleFailures(directory).length, 2);
  assert.match(titleFailures(directory).join('\n'), /client\/guide\.html: has 0 <title> elements/);
  assert.match(titleFailures(directory).join('\n'), /server\/movies\.html: has 1 <title> elements and it is empty/);
});

test('a template carries v1\'s share card, noindex,nofollow and its own title, and no canonical, og:url, JSON-LD or loader data', async () => {
  const {SHARE_CARD, templateFailures} = await checker;
  const {HTML_CACHE}: typeof import('../../config/webHeaders.cjs') = require('../../config/webHeaders.cjs');
  const page = {path: '/title/movie/1-x', title: 'Movie | Yify', tab: true};
  const head = [
    '<title>Movie | Yify</title>',
    `<meta name="description" content="${SHARE_CARD.description}"/>`,
    '<meta name="robots" content="noindex, nofollow"/>',
    `<meta property="og:title" content="${SHARE_CARD.title}"/>`,
    `<meta property="og:description" content="${SHARE_CARD.description}"/>`,
    '<meta property="og:site_name" content="Yify"/>',
    '<meta property="og:type" content="website"/>',
    `<meta property="og:image" content="${SHARE_CARD.image}"/>`,
    `<meta property="og:image:alt" content="${SHARE_CARD.alt}"/>`,
    '<meta property="og:image:width" content="1200"/>',
    '<meta property="og:image:height" content="630"/>',
    '<meta name="twitter:card" content="summary_large_image"/>',
    `<meta name="twitter:title" content="${SHARE_CARD.title}"/>`,
    `<meta name="twitter:description" content="${SHARE_CARD.description}"/>`,
    `<meta name="twitter:image" content="${SHARE_CARD.image}"/>`,
  ].join('');
  const body = '<div id="root"><a href="/" aria-current="page">Home</a><main id="main">Loading title</main></div>';
  const html = `<html><head>${head}</head><body>${body}</body></html>`;
  const headers = new Headers({'x-robots-tag': 'noindex', 'cache-control': 's-maxage=600, public, max-age=0, stale-while-revalidate=600'});
  assert.equal(HTML_CACHE, 'public, max-age=0, s-maxage=600, stale-while-revalidate=600');
  assert.deepEqual(templateFailures(page, html, headers), []);
  const canonical = html.replace('</head>', '<link rel="canonical" href="https://yify.expo.app/title/movie/1-x"/><meta property="og:url" content="https://yify.expo.app/title/movie/1-x"/></head>');
  assert.deepEqual(templateFailures(page, canonical, headers), [
    '/title/movie/1-x: carries canonical links ["https://yify.expo.app/title/movie/1-x"]; a template has no canonical',
    '/title/movie/1-x: carries og:url https://yify.expo.app/title/movie/1-x; a template has none',
  ]);
  const noCard = html.replace('<meta property="og:image:width" content="1200"/>', '').replace('summary_large_image', 'summary');
  assert.deepEqual(templateFailures(page, noCard, headers), [
    '/title/movie/1-x: og:image:width is null, expected "1200"',
    '/title/movie/1-x: twitter:card is "summary", expected "summary_large_image"',
  ]);
  assert.deepEqual(templateFailures(page, html, new Headers({'cache-control': 'public, s-maxage=3600'})), [
    '/title/movie/1-x: X-Robots-Tag is absent, expected noindex',
    '/title/movie/1-x: Cache-Control is public, s-maxage=3600, expected public, max-age=0, s-maxage=600, stale-while-revalidate=600',
  ]);
  const legacy = {path: '/movie/abc', title: 'Opening link | Yify', tab: false};
  assert.deepEqual(templateFailures(legacy, html.replace('Movie | Yify', 'Opening link | Yify').replace(body, '<div id="root"></div>'), new Headers({'cache-control': HTML_CACHE})), []);
  const seeded = html.replace('</body>', '<script type="application/ld+json">{"@type":"Movie"}</script><script>globalThis.__EXPO_ROUTER_LOADER_DATA__ = JSON.parse("{}");</script></body>');
  assert.deepEqual(templateFailures(page, seeded, headers), ['/title/movie/1-x: carries JSON-LD', '/title/movie/1-x: embeds loader data']);
});

test('a page answers the same bytes and headers for every Accept and every host, apart from the date', async () => {
  const {headerDifferences} = await checker;
  const plain = new Headers({'content-type': 'text/html', 'cache-control': 'public', date: 'a'});
  assert.deepEqual(headerDifferences(plain, new Headers({'content-type': 'text/html', 'cache-control': 'public', date: 'b'})), []);
  assert.deepEqual(headerDifferences(plain, new Headers({'content-type': 'text/html', date: 'a', vary: 'Accept'})), ['cache-control: absent instead of public', 'vary: Accept instead of absent']);
});

test('the canonical URL is replaced in place: replaceState writes it, nothing is pushed, history keeps its length and the screen stays mounted', async () => {
  const {canonicalVerdict} = await checker;
  const row = {path: '/title/movie/1', url: '/title/movie/1-the-matrix'};
  const frame = (path: string, screen: number, heading: string, length = 2) => ({path, screen, heading, length});
  const good = {pushes: 0, replaces: ['/title/movie/1-the-matrix'], startLength: 2, frames: [frame('/title/movie/1', 1, 'Loading title'), frame('/title/movie/1', 2, 'The Matrix'), frame('/title/movie/1-the-matrix', 2, 'The Matrix')]};
  assert.deepEqual(canonicalVerdict(row, good, 'The Matrix'), []);
  const remounted = {...good, frames: [...good.frames.slice(0, 2), frame('/title/movie/1-the-matrix', 3, 'The Matrix')]};
  assert.deepEqual(canonicalVerdict(row, remounted, 'The Matrix'), ['/title/movie/1: the title screen remounted when the URL changed (screen 2 was replaced)']);
  const pushed = {...good, pushes: 1, replaces: [], frames: [...good.frames.slice(0, 2), frame('/title/movie/1-the-matrix', 2, 'The Matrix', 3)]};
  assert.deepEqual(canonicalVerdict(row, pushed, 'The Matrix'), [
    '/title/movie/1: 1 history entries were pushed; the canonical URL replaces the entry',
    '/title/movie/1: history.replaceState never wrote /title/movie/1-the-matrix',
    '/title/movie/1: history.length went from 2 to 3',
  ]);
  const kept = {...good, replaces: [], frames: good.frames.slice(0, 2)};
  assert.deepEqual(canonicalVerdict(row, kept, 'The Matrix'), [
    '/title/movie/1: the address bar ended at /title/movie/1, expected /title/movie/1-the-matrix',
    '/title/movie/1: history.replaceState never wrote /title/movie/1-the-matrix',
  ]);
  assert.deepEqual(canonicalVerdict(row, null, 'The Matrix'), ['/title/movie/1: the canonical probe did not run']);
});

test('the browser console summary counts hydration errors and page exceptions over every tab', async () => {
  const {consoleSummary} = await checker;
  assert.deepEqual(consoleSummary([]), {tabs: 0, exceptions: 0, hydration: 0, other: 0});
  const logs = [
    {exceptions: [], console: ['warning: Each child in a list should have a unique "key" prop.']},
    {exceptions: ['TypeError: x is undefined\n    at y'], console: ['error: Hydration failed because the server rendered HTML didn\'t match the client.', 'error: Minified React error #418']},
  ];
  assert.deepEqual(consoleSummary(logs), {tabs: 2, exceptions: 1, hydration: 2, other: 1});
});

test('the preview export is the production export with noindex,nofollow on every page file and route, and nothing else changed', async (t) => {
  const {namedBuild, previewExportFailures, robotsMetas} = await checker;
  const {derivePreviewExport, writeBuildFile} = await import('../../scripts/finalize-web-export.mts');
  const directory = scratch(t);
  const dist = join(directory, 'dist');
  const preview = join(directory, 'dist-preview');
  const page = (title: string, robots = '') => `<!DOCTYPE html><html><head><title>${title}</title>${robots}</head><body><div id="root"></div></body></html>`;
  write(join(dist, 'server/(tabs)/(home)/index.html'), page('Home'));
  write(join(dist, 'server/(tabs)/(home)/shows.html'), page('Shows | Yify', '<meta name="robots" content="noindex, follow"/>'));
  write(join(dist, 'server/+not-found.html'), page('Yify'));
  write(join(dist, 'server/_expo/functions/api/v2/health+api.js'), 'module.exports = 1;');
  write(join(dist, 'server/_expo/functions/api/v2/health+api.js.map'), '{}');
  write(join(dist, 'client/guide.html'), page('How Yify works'));
  write(join(dist, 'client/guide/index.html'), page('How Yify works'));
  write(join(dist, 'client/_expo/static/js/web/entry.js'), 'console.log(1)');
  const manifest = {
    apiRoutes: [{file: '_expo/functions/api/v2/health+api.js', page: '/api/v2/health', namedRegex: '^/api/v2/health(?:/)?$', routeKeys: {}}],
    htmlRoutes: [
      {file: './(tabs)/(home)/index.tsx', page: '/(tabs)/(home)/index', namedRegex: '^(?:/\\(tabs\\))?(?:/\\(home\\))?(?:/)?$', routeKeys: {}},
      {file: './(tabs)/(home,search)/shows.tsx', page: '/(tabs)/(home)/shows', namedRegex: '^(?:/\\(tabs\\))?(?:/\\(home\\))?/shows(?:/)?$', routeKeys: {}},
    ],
    notFoundRoutes: [{file: './+not-found.tsx', page: '/+not-found', namedRegex: '^(?:/(?<notfound>.+?))?(?:/)?$', routeKeys: {notfound: 'not-found'}}],
    redirects: [],
    rewrites: [],
    middleware: {file: '_expo/functions/+middleware.js'},
    headers: {'X-Content-Type-Options': 'nosniff'},
    pageHeaders: [
      {headers: {'Cache-Control': 'public, max-age=0'}, namedRegex: '^(?:/(?<path>.+?))?(?:/)?$'},
      {headers: {'X-Robots-Tag': 'noindex'}, namedRegex: '^/shows(?:/)?$'},
    ],
  };
  write(join(dist, 'server/_expo/routes.json'), JSON.stringify(manifest));
  const build = writeBuildFile(dist);
  const derived = derivePreviewExport(dist, preview);
  assert.deepEqual(derived.failures, []);
  assert.deepEqual(derived.rewritten, ['client/guide.html', 'client/guide/index.html', 'server/(tabs)/(home)/index.html', 'server/(tabs)/(home)/shows.html', 'server/+not-found.html', 'server/_expo/routes.json']);
  assert.deepEqual(previewExportFailures(preview, dist), []);
  assert.equal(namedBuild(preview), build);
  for (const file of ['server/(tabs)/(home)/index.html', 'server/(tabs)/(home)/shows.html', 'client/guide/index.html']) {
    assert.deepEqual(robotsMetas(readFileSync(join(preview, file), 'utf8')), ['noindex, nofollow'], file);
  }
  const previewRoutes: RoutesManifest = JSON.parse(readFileSync(join(preview, 'server/_expo/routes.json'), 'utf8'));
  assert.deepEqual(previewRoutes.headers, manifest.headers);
  assert.deepEqual(previewRoutes.pageHeaders!.map((rule) => rule.headers), [{'Cache-Control': 'public, max-age=0'}, {'X-Robots-Tag': 'noindex, nofollow'}, {'X-Robots-Tag': 'noindex, nofollow'}]);
  assert.equal(readFileSync(join(preview, 'server/_expo/functions/api/v2/health+api.js.map'), 'utf8'), '{}');
  write(join(preview, 'client/_expo/static/js/web/entry.js'), 'console.log(2)');
  write(join(preview, 'client/terms.html'), page('Terms'));
  write(join(preview, 'client/guide.html'), page('How Yify works', '<meta name="robots" content="noindex, follow">'));
  write(join(preview, 'server/_expo/routes.json'), JSON.stringify({...previewRoutes, headers: {...manifest.headers, 'X-Robots-Tag': 'noindex, nofollow'}}));
  rmSync(join(preview, 'client/build.json'));
  const failures = previewExportFailures(preview, dist);
  assert.ok(failures.some((failure) => /dist\/client\/build\.json is missing from /.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /dist-preview\/client\/build\.json names no build, so the deploy could not tell when the preview alias serves this export$/.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /client\/terms\.html is not in /.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /client\/_expo\/static\/js\/web\/entry\.js differs from .*; only the HTML files and routes\.json may change/.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /client\/guide\.html is not .*'s page with the preview robots meta/.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /client\/guide\.html: robots meta \["noindex, follow"\], expected exactly \["noindex, nofollow"\]/.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /the global headers differ from .*, so API responses would change/.test(failure)), failures.join('\n'));
  assert.ok(failures.some((failure) => /the global headers carry X-Robots-Tag, which would reach API responses/.test(failure)), failures.join('\n'));
  assert.deepEqual(derivePreviewExport(dist, dist).failures, [`the preview export ${dist} must be a directory of its own, outside ${dist}`]);
  write(join(directory, 'notes/readme.txt'), 'keep');
  assert.match(derivePreviewExport(dist, join(directory, 'notes')).failures[0], /exists and is not a web export/);
  assert.equal(readFileSync(join(directory, 'notes/readme.txt'), 'utf8'), 'keep');
});

test('redirect locations must stay relative or on the production origin', async () => {
  const {isAllowedLocation, localTarget} = await checker;
  for (const location of ['/', '/title/movie/603-the-matrix', '/(tabs)/(home)', 'https://yify.expo.app/privacy.html']) {
    assert.equal(isAllowedLocation(location), true, location);
  }
  for (const location of ['//evil.example/', '/\\evil.example', 'https://yify.expo.app.evil.example/', 'http://yify.expo.app/', 'https://yify--v2.expo.app/', 'title', '', null]) {
    assert.equal(isAllowedLocation(location), false, String(location));
  }
  assert.equal(localTarget('https://yify.expo.app/privacy.html?x=1', 'http://127.0.0.1:9').href, 'http://127.0.0.1:9/privacy.html?x=1');
  assert.equal(localTarget('/privacy/', 'http://127.0.0.1:9').href, 'http://127.0.0.1:9/privacy/');
  assert.equal(localTarget('https://example.com/a', 'http://127.0.0.1:9').href, 'https://example.com/a');
});

test('group segments are found in the path, never in the query', async () => {
  const {hasGroupSegments} = await checker;
  assert.equal(hasGroupSegments('/(tabs)/(library)/library'), true);
  assert.equal(hasGroupSegments('/(tabs)/(home,search,library,you)/title/movie/603-the-matrix?ref=share'), true);
  assert.equal(hasGroupSegments('/library/watched?tab=insights'), false);
  assert.equal(hasGroupSegments('/search?next=/(tabs)/(search)/search'), false);
  assert.equal(hasGroupSegments('/search#/(tabs)'), false);
  assert.equal(hasGroupSegments(null), false);
  assert.equal(hasGroupSegments(''), false);
});

test('destinations compare the group-free path and the query as a set', async () => {
  const {sameDestination} = await checker;
  assert.equal(sameDestination('/(tabs)/(library)/library/watched?tab=insights', '/library/watched?tab=insights'), true);
  assert.equal(sameDestination('/search?type=movie&q=the%20matrix', '/search?q=the+matrix&type=movie'), true);
  assert.equal(sameDestination('/(tabs)/(home)', '/'), true);
  assert.equal(sameDestination('/search?type=tv', '/search'), false);
  assert.equal(sameDestination('/library', '/library/recent'), false);
});

test('head parsing decodes entities and reads only the document head', async () => {
  const {decodeEntities, documentTitle, documentTitles, isNoindex, jsonLdBlocks, linkHrefs, loaderDataKeys, metaContent, visibleText} = await checker;
  assert.equal(decodeEntities('&amp;&lt;&gt;&quot;&#39;&#x27;&nbsp;&unknown;'), `&<>"'' &unknown;`);
  assert.deepEqual(documentTitles(TITLE_HTML), ['The Matrix (1999) — trailer, cast & where to watch | Yify']);
  assert.equal(documentTitle('<html></html>'), null);
  assert.equal(metaContent(TITLE_HTML, 'description'), "Set in the 22nd century 'quoted'");
  assert.equal(metaContent(TITLE_HTML, 'og:image'), 'https://image.tmdb.org/t/p/w1280/a.jpg');
  assert.equal(metaContent(TITLE_HTML, 'robots'), 'noindex, nofollow');
  assert.equal(metaContent(TITLE_HTML, 'twitter:card'), null);
  assert.deepEqual(linkHrefs(TITLE_HTML, 'canonical'), ['https://yify.expo.app/title/movie/603-the-matrix']);
  assert.deepEqual(linkHrefs(TITLE_HTML, 'stylesheet'), ['/a.css']);
  assert.deepEqual(jsonLdBlocks(TITLE_HTML), [{'@context': 'https://schema.org', '@type': 'Movie', name: 'The <Matrix'}]);
  assert.throws(() => jsonLdBlocks('<script type="application/ld+json">{</script>'), SyntaxError);
  assert.deepEqual(loaderDataKeys(TITLE_HTML), ['/title/tv/1399-game-of-thrones/index']);
  assert.equal(loaderDataKeys('<html></html>'), null);
  assert.equal(isNoindex(TITLE_HTML, new Headers()), true);
  assert.equal(isNoindex('<head></head>', new Headers({'x-robots-tag': 'noindex'})), true);
  assert.equal(isNoindex('<head><meta name="robots" content="index, follow"/></head>', new Headers()), false);
  assert.equal(visibleText(TITLE_HTML), 'The Matrix (1999) — trailer, cast & where to watch | Yify The Matrix');
});

test('the theme boot colours are read from the server HTML', async () => {
  const {bootColors} = await checker;
  const html = '<head><script>(function(c){try{}catch(e){}})({"prefsKey":"v2.prefs","themes":["system","light","dark"],"light":"#F5F6F9","dark":"#0B0D13"});</script></head>';
  assert.deepEqual(bootColors(html), {light: '#F5F6F9', dark: '#0B0D13'});
  assert.equal(bootColors('<head></head>'), null);
  assert.equal(bootColors('<script>(function(c){})({"prefsKey":"v2.prefs","light":1});</script>'), null);
});

test('release values in a page are found by size and by release words', async () => {
  const {RELEASE_VALUES, releaseLeaks} = await checker;
  assert.deepEqual(RELEASE_VALUES, ['1.33 GB', '2.73 GB', '6.6 GB']);
  assert.deepEqual(releaseLeaks('<main>The Matrix Resurrections 5.6/10</main>'), []);
  assert.deepEqual(releaseLeaks('<main>1080p 2.73 GB</main>'), ['2.73 GB']);
  assert.deepEqual(releaseLeaks('<main>100 seeds</main>'), ['seeds']);
  assert.deepEqual(releaseLeaks('<a href="magnet:?xt=urn:btih:0">'), ['magnet']);
});

test('percentiles take the nearest rank', async () => {
  const {percentile} = await checker;
  assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 0.9), 5);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2);
  assert.equal(percentile([7], 0.5), 7);
  assert.ok(Number.isNaN(percentile([], 0.5)));
});

test('fixture data is found by the exact value of each JSON module, release lists included', async (t) => {
  const {fixtureFingerprints, fixtureModuleBytes, fixtureModules, serverBundleSize} = await checker;
  const directory = scratch(t);
  const title = {v: 2, title: {overview: 'A computer hacker learns the truth about reality', adult: false, rating: 8.7, list: [1, '}']}};
  const releases = {v: 2, releases: [{quality: '1080p', size: '1.9 GB', seeds: 12}, {quality: '720p', size: '950 MB', seeds: 3}]};
  write(join(directory, 'fixtures/title.json'), JSON.stringify(title));
  write(join(directory, 'fixtures/nested/releases.json'), JSON.stringify(releases, null, 2));
  const fingerprints = fixtureFingerprints(join(directory, 'fixtures'));
  const titleName = rootRelative(join(directory, 'fixtures/title.json'));
  const releasesName = rootRelative(join(directory, 'fixtures/nested/releases.json'));
  assert.deepEqual([...fingerprints.values()], [[releasesName], [titleName]]);
  const titleLiteral = '{v:2,title:{overview:"A computer hacker learns the truth about reality",adult:!1,rating:8.7,list:[1,"}"]}}';
  const releasesLiteral = '{v:2,releases:[{quality:"1080p",size:"1.9 GB",seeds:12},{quality:"720p",size:"950 MB",seeds:3}]}';
  const bundle = [
    '__d(function(g,r,i,a,m,e,d){m.exports={appName:"Yify"}},1,[]);',
    `__d(function(g,r,i,a,m,e,d){m.exports=${titleLiteral}},2,[]);`,
    '__d(function(g,r,i,a,m,e,d){"use strict";e.answer=42},3,[]);',
    `__d(function(t,e,o,i,n,a,s){n.exports=${releasesLiteral}},4,[]);`,
    '__d(function(g,r,i,a,m,e,d){m.exports={releases:r(d[0])}},5,[6]);',
    '__d(function(g,r,i,a,m,e,d){m.exports={v:2,releases:[{quality:"1080p",size:"1.9 GB",seeds:13}]}},7,[]);',
  ].join('\n');
  assert.deepEqual(fixtureModules(bundle, fingerprints), [
    {names: [titleName], bytes: Buffer.byteLength(titleLiteral)},
    {names: [releasesName], bytes: Buffer.byteLength(releasesLiteral)},
  ]);
  assert.equal(fixtureModuleBytes(bundle, fingerprints), Buffer.byteLength(titleLiteral) + Buffer.byteLength(releasesLiteral));
  assert.equal(fixtureModuleBytes(bundle, new Map()), 0);
  write(join(directory, 'dist/server/_expo/loaders/a.js'), bundle);
  write(join(directory, 'dist/server/_expo/loaders/a.js.map'), '{"mappings":""}');
  write(join(directory, 'dist/server/_expo/routes.json'), '{}');
  assert.deepEqual(serverBundleSize(join(directory, 'dist'), fingerprints), {
    bytes: Buffer.byteLength(bundle) + 2,
    maps: 15,
    fixtureBytes: Buffer.byteLength(titleLiteral) + Buffer.byteLength(releasesLiteral),
    fixtureBundles: 1,
    fixtures: [releasesName, titleName].sort(),
  });
});

test('every repository fixture is fingerprinted, and the fixture export must carry all but the test-only recordings', async () => {
  const {FIXTURE_DIRECTORIES, TEST_ONLY_FIXTURES, expectedFixtures, fixtureFingerprints} = await checker;
  assert.deepEqual(FIXTURE_DIRECTORIES, ['src/server/fixtures/v2', 'src/server/sources/fixtures']);
  assert.deepEqual(TEST_ONLY_FIXTURES, ['src/server/sources/fixtures/loaderRecordings.json']);
  const names = [...fixtureFingerprints().values()].flat();
  const titles = readdirJson(join(ROOT, 'src/server/fixtures/v2'));
  assert.equal(titles.length, 60);
  for (const file of [...titles, 'src/server/sources/fixtures/recordings.json', ...TEST_ONLY_FIXTURES]) assert.ok(names.includes(file), file);
  assert.ok(names.some((name) => /\/releases\.movie\.\d+\.json$/.test(name)));
  assert.deepEqual(expectedFixtures(), [...titles, 'src/server/sources/fixtures/recordings.json'].sort());
});

function readdirJson(directory: string): string[] {
  return (require('node:fs') as typeof import('node:fs')).readdirSync(directory).filter((name) => name.endsWith('.json')).map((name) => rootRelative(join(directory, name))).sort();
}

test('the export replays every v1 golden that needs no token, environment, upstream override or preflight', async () => {
  const {exportGoldenCases, goldenDifferences} = await checker;
  const cases = exportGoldenCases();
  const names = cases.map(({testCase}) => testCase.name);
  assert.ok(cases.length >= 45, String(cases.length));
  for (const name of ['catalog movies v=2', 'catalog missing movie', 'catalog anime v=2', 'catalog POST 405', 'subscriber without authorization 401', 'status disabled']) assert.ok(names.includes(name), name);
  assert.ok(cases.every(({testCase, golden}) => !(['HEAD', 'OPTIONS'] as (string | undefined)[]).includes(testCase.method) && testCase.auth === undefined && testCase.upstream === undefined && golden!.response !== undefined));
  const golden: GoldenResponse = {status: 200, headers: [['cache-control', 'no-store'], ['vary', 'Authorization']], body: '{}'};
  assert.deepEqual(goldenDifferences(golden, 200, new Headers({'cache-control': 'no-store', 'vary': 'Authorization, Accept-Encoding'}), '{}'), []);
  assert.deepEqual(goldenDifferences(golden, 502, new Headers({'vary': 'Accept'}), '{"error":1}'), [
    'status 502, expected 200',
    'cache-control: absent, expected no-store',
    'vary: Accept, expected Authorization',
    'the body bytes differ',
  ]);
});

test('the command line takes the production export, an optional fixture export and optional browser settings, or a preview export to compare', async () => {
  const {fixtureExportDirectory, parseArguments} = await checker;
  assert.deepEqual(parseArguments(['dist']), {distDirectory: 'dist', fixtures: null, browser: null, profile: null, shots: null, previewOf: null});
  assert.deepEqual(parseArguments(['dist', '--fixtures', 'dist-f', '--browser', '/bin/chrome', '--shots', '/tmp/shots', '--profile', '/tmp/p']), {
    distDirectory: 'dist',
    fixtures: 'dist-f',
    browser: '/bin/chrome',
    profile: '/tmp/p',
    shots: '/tmp/shots',
    previewOf: null,
  });
  assert.deepEqual(parseArguments(['dist-preview', '--preview-of', 'dist']), {distDirectory: 'dist-preview', fixtures: null, browser: null, profile: null, shots: null, previewOf: 'dist'});
  assert.equal(parseArguments(['dist-preview', '--preview-of', 'dist', '--browser', '/bin/chrome']), null);
  assert.equal(parseArguments(['dist-preview', '--preview-of']), null);
  assert.equal(parseArguments(['dist', '--strict']), null);
  assert.equal(parseArguments([]), null);
  assert.equal(parseArguments(['dist', 'extra']), null);
  assert.equal(parseArguments(['dist', '--browser']), null);
  assert.equal(parseArguments(['dist', '--fixtures']), null);
  assert.equal(parseArguments(['dist', '--browser', '--shots']), null);
  assert.equal(parseArguments(['dist', '--verbose']), null);
  assert.equal(fixtureExportDirectory('dist'), 'dist-fixtures');
  assert.equal(fixtureExportDirectory('out/web/'), 'out/web-fixtures');
  assert.equal(fixtureExportDirectory('dist', 'other'), 'other');
});

test('the S1-4 server budget fails above 5,000,000 bytes and names the largest contributors', async () => {
  const {SERVER_BUDGET_BYTES, SERVER_CONTRIBUTOR_LIMIT, contributorSummary, serverBudgetFailure} = await checker;
  assert.equal(SERVER_BUDGET_BYTES, 5_000_000);
  assert.equal(SERVER_CONTRIBUTOR_LIMIT, 8);
  const contributors = [
    {name: 'expo-router', bytes: 514_301},
    {name: 'jose', bytes: 447_940},
    {name: 'src/server/http', bytes: 440_030},
  ];
  assert.equal(serverBudgetFailure({bytes: 5_000_000}, contributors), null);
  assert.equal(
    serverBudgetFailure({bytes: 5_000_001}, contributors, {limit: 2}),
    'dist/server: 5000001 bytes without source maps, 1 bytes over the 5000000 byte budget of C3.3 S1-4. Largest contributors, in bytes summed over every server bundle: expo-router 514301, jose 447940',
  );
  assert.match(serverBudgetFailure({bytes: 6_000_000}, [], {label: 'out/server'})!, /^out\/server: 6000000 bytes .*: none attributed$/);
  const many = Array.from({length: 12}, (_, index) => ({name: `package-${index}`, bytes: 100 - index}));
  assert.match(contributorSummary(many), /^package-0 100, .*, package-7 93$/);
});

test('a production export with fixture data, or a fixture export missing a fixture, fails and names the files', async () => {
  const {fixtureExportFailure, productionFixtureFailure} = await checker;
  assert.equal(productionFixtureFailure({fixtures: [], fixtureBytes: 0, fixtureBundles: 0}), null);
  assert.equal(
    productionFixtureFailure({fixtures: ['src/server/fixtures/v2/home.json', 'src/server/sources/fixtures/recordings.json'], fixtureBytes: 1234, fixtureBundles: 2}),
    `dist/server: carries fixture data from src/server/fixtures/v2/home.json, src/server/sources/fixtures/recordings.json (1234 bytes in 2 bundles); production exports resolve the fixture modules to ${FIXTURE_STUB} unless ${FIXTURE_FLAG}=1`,
  );
  assert.equal(fixtureExportFailure({fixtures: ['a.json', 'b.json']}, ['a.json', 'b.json']), null);
  assert.equal(fixtureExportFailure({fixtures: ['a.json']}, ['a.json', 'b.json', 'c.json']), 'dist-fixtures/server: lacks 2 of the 3 fixtures the page checks and the click-through read: b.json, c.json');
});

test('the production checks measure the production export, refuse fixture data and need the fixture export to serve the same client', async (t) => {
  const {SERVER_BUDGET_BYTES, buildFileFailure, checkProductionExport, clientDifferences, fixtureFingerprints} = await checker;
  const {writeBuildFile} = await import('../../scripts/finalize-web-export.mts');
  const directory = scratch(t);
  write(join(directory, 'fixtures/title.json'), JSON.stringify({v: 2, title: {id: 1}}));
  write(join(directory, 'fixtures/home.json'), JSON.stringify({v: 2, hero: [1]}));
  const fingerprints = fixtureFingerprints(join(directory, 'fixtures'));
  const production = join(directory, 'dist');
  const fixtures = join(directory, 'dist-fixtures');
  const code = '__d(function(g,r,i,a,m,e,d){m.exports={appName:"Yify"}},1,[]);';
  const titleModule = '__d(function(g,r,i,a,m,e,d){m.exports={v:2,title:{id:1}}},2,[]);';
  const homeModule = '__d(function(g,r,i,a,m,e,d){m.exports={v:2,hero:[1]}},3,[]);';
  write(join(production, 'server/_expo/functions/api/v2/home+api.js'), code);
  write(join(production, 'server/_expo/routes.json'), '{}');
  write(join(fixtures, 'server/_expo/functions/api/v2/home+api.js'), [code, titleModule, homeModule].join('\n'));
  write(join(fixtures, 'server/_expo/routes.json'), '{}');
  for (const root of [production, fixtures]) {
    write(join(root, 'client/_expo/static/js/web/entry-0123.js'), 'console.log(1)');
    write(join(root, 'client/favicon.ico'), 'icon');
  }
  const build = writeBuildFile(production);
  assert.notEqual(writeBuildFile(fixtures), build);
  const passed = checkProductionExport(production, fixtures, fingerprints);
  assert.deepEqual(passed.failures, []);
  assert.deepEqual(passed.rows.map((row) => `${row.check}:${row.status}`), ['server bundle:pass', 'production fixtures:none', 'fixture export:complete', 'client identity:identical', 'build file:current']);
  assert.equal(passed.rows.at(-1)!.detail, build);
  assert.match(passed.notes[0], new RegExp(`/server: ${Buffer.byteLength(code) + 2} bytes without source maps, ${SERVER_BUDGET_BYTES - Buffer.byteLength(code) - 2} under the 5000000 byte budget`));
  write(join(production, 'server/_expo/functions/api/v2/home+api.js'), [code, homeModule].join('\n'));
  write(join(fixtures, 'server/_expo/functions/api/v2/home+api.js'), [code, titleModule].join('\n'));
  write(join(fixtures, 'client/_expo/static/js/web/entry-0123.js'), 'console.log(2)');
  write(join(fixtures, 'client/extra.js'), '');
  const failed = checkProductionExport(production, fixtures, fingerprints);
  assert.equal(failed.failures.length, 4);
  assert.match(failed.failures[0], /\/dist\/server: carries fixture data from .*fixtures\/home\.json \(\d+ bytes in 1 bundles\)/);
  assert.match(failed.failures[1], /\/dist-fixtures\/server: lacks 1 of the 2 fixtures .*fixtures\/home\.json$/);
  assert.match(failed.failures[2], /\/dist-fixtures\/client differs from .*\/dist\/client in 2 files \(_expo\/static\/js\/web\/entry-0123\.js differs; extra\.js is only in the fixture export\)/);
  assert.match(failed.failures[3], new RegExp(`/dist/client/build\\.json names build ${build}, but the export's client and server files hash to [0-9a-f]{64}, so the deploy could not tell this export from the one it replaces\\. Run node scripts/finalize-web-export\\.mts \\S+/dist after the last change to the export$`));
  assert.equal(failed.rows.at(-1)!.status, 'fail');
  assert.deepEqual(clientDifferences(fixtures, production), ['_expo/static/js/web/entry-0123.js differs', 'extra.js is only in the production export']);
  rmSync(join(production, 'client/build.json'));
  assert.match(buildFileFailure(production, 'dist')!, /^dist\/client\/build\.json names no build, but the export's client and server files hash to [0-9a-f]{64}, /);
  writeBuildFile(production);
  assert.equal(buildFileFailure(production), null);
  write(join(production, 'server/_expo/functions/api/v2/home+api.js'), code);
  write(join(production, 'server/_expo/functions/padding.js'), 'x'.repeat(SERVER_BUDGET_BYTES - Buffer.byteLength(code) - 2));
  assert.equal(checkProductionExport(production, production, fingerprints).rows[0].status, 'pass');
  write(join(production, 'server/_expo/functions/padding.js'), 'x'.repeat(SERVER_BUDGET_BYTES - Buffer.byteLength(code) - 1));
  const over = checkProductionExport(production, production, fingerprints);
  assert.equal(over.rows[0].status, 'fail');
  assert.match(over.failures[0], /\/dist\/server: 5000001 bytes without source maps, 1 bytes over the 5000000 byte budget of C3.3 S1-4\. Largest contributors, in bytes summed over every server bundle: \(unmapped\) 4999999$/);
});

test('error chains are printed down to the socket error that caused them', async () => {
  const {describeError} = await checker;
  const socket = Object.assign(new Error('read ECONNRESET'), {code: 'ECONNRESET'});
  assert.equal(describeError(new Error('/ could not be fetched', {cause: new TypeError('fetch failed', {cause: socket})})), '/ could not be fetched <- fetch failed <- read ECONNRESET');
  assert.equal(describeError(Object.assign(new Error('other side closed'), {code: 'UND_ERR_SOCKET'})), 'other side closed (UND_ERR_SOCKET)');
  assert.equal(describeError('plain'), 'plain');
});

test('every browser check blocks every host but loopback at the resolver', async (t) => {
  const {HOST_RESOLVER_RULES, launchBrowser} = await checker;
  assert.equal(HOST_RESOLVER_RULES, 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
  const directory = scratch(t);
  const binary = join(directory, 'browser');
  const recorded = join(directory, 'arguments');
  writeFileSync(binary, `#!/bin/sh\nprintf '%s\\n' "$@" > '${recorded}'\nexit 3\n`, {mode: 0o755});
  await assert.rejects(launchBrowser(binary, join(directory, 'profile')), /did not open a DevTools port/);
  const argv = readFileSync(recorded, 'utf8').trimEnd().split('\n');
  assert.ok(argv.includes(`--host-resolver-rules=${HOST_RESOLVER_RULES}`), argv.join(' '));
  assert.ok(argv.includes('--headless=new'));
  assert.equal(argv.at(-1), 'about:blank');
});

const VLQ_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function vlq(value: number): string {
  let rest = value < 0 ? -value * 2 + 1 : value * 2;
  let encoded = '';
  do {
    const digit = rest % 32;
    rest = Math.floor(rest / 32);
    encoded += VLQ_ALPHABET[rest > 0 ? digit + 32 : digit];
  } while (rest > 0);
  return encoded;
}

function encodeMappings(lines: number[][][]): string {
  let source = 0;
  return lines.map((segments) => {
    let column = 0;
    return segments.map((segment) => {
      const fields = [segment[0] - column];
      column = segment[0];
      if (segment.length > 1) {
        fields.push(segment[1] - source, 0, 0);
        source = segment[1];
      }
      return fields.map(vlq).join('');
    }).join(',');
  }).join(';');
}

test('source map mappings decode to the generated column and source of every segment', async () => {
  const {mappingLines} = await checker;
  assert.deepEqual(mappingLines('AAAA,KCAA;ADAA'), [[[0, 0], [5, 1]], [[0, 0]]]);
  assert.deepEqual(mappingLines('gBAAA'), [[[16, 0]]]);
  assert.deepEqual(mappingLines('AAAAC,EAAA'), [[[0, 0], [2, 0]]]);
  assert.deepEqual(mappingLines('A,CCAA;;'), [[[0, -1], [1, 1]], [], []]);
  assert.deepEqual(mappingLines(''), [[]]);
  assert.throws(() => mappingLines('A*'), /invalid source map mapping character/);
  const lines = [[[0, 3], [70_000, 0], [70_031, 7]], [[0], [4, 2]], []];
  assert.deepEqual(mappingLines(encodeMappings(lines)), [[[0, 3], [70_000, 0], [70_031, 7]], [[0, -1], [4, 2]], []]);
});

test('contributors are named by package, by the first levels of src, or as runtime code', async () => {
  const {RUNTIME_CONTRIBUTOR, contributorName} = await checker;
  assert.equal(contributorName('/node_modules/@revenuecat/purchases-js/dist/Purchases.es.js'), '@revenuecat/purchases-js');
  assert.equal(contributorName('/node_modules/react-native-reanimated/lib/module/index.js'), 'react-native-reanimated');
  assert.equal(contributorName('/node_modules/expo-router/node_modules/@react-navigation/native/lib/index.js'), '@react-navigation/native');
  assert.equal(contributorName('\0shim:react-native-web/dist/exports/AppRegistry/AppContainer.js'), 'react-native-web');
  assert.equal(contributorName('/src/server/tmdb/client.ts'), 'src/server/tmdb');
  assert.equal(contributorName('/src/core/ui/components/Sheet.tsx'), 'src/core/ui');
  assert.equal(contributorName('/src/server/env.ts'), 'src/server');
  assert.equal(contributorName('/src/entry.ts'), 'src/entry.ts');
  assert.equal(contributorName('/app/(tabs)/_layout.tsx'), 'app');
  assert.equal(contributorName('/app?ctx=c9915d5ced2b656047aa496292a87964b21f4221'), 'app');
  assert.equal(contributorName('/config/brand.json'), 'config');
  for (const source of ['__prelude__', '\0polyfill:external-require', '\0node:crypto', '__sentry-options__']) {
    assert.equal(contributorName(source), RUNTIME_CONTRIBUTOR, JSON.stringify(source));
  }
});

test('bundle bytes go to the source of each mapped span, module wrappers included, and fixture data is left out', async () => {
  const {UNMAPPED_CONTRIBUTOR, bundleContributions, groupContributors} = await checker;
  const fixture = '{v:2,overview:"A computer hacker learns the truth about reality"}';
  const fixtureLine = `__d(function(g,r,i,a,m,e,d){m.exports=${fixture}},3,[]);`;
  const wrapped = '__d(function(g,r,i,a,m,e,d){e.run=function(){return 1}},1,[2]);';
  const lines = [wrapped, 'é=1;', '/* license */', fixtureLine, 'tail'];
  const code = lines.join('\n');
  const map = {
    sources: ['/node_modules/@scope/pkg/index.js', '/src/features/home/a.ts', '/node_modules/react-dom/cjs/x.js'],
    mappings: encodeMappings([[[0], [28, 0], [40, 0]], [[0, 1], [1, 2]], [], [[0]], [[0, 0]]]),
  };
  const fixtureBytes = (line: string) => (line === fixtureLine ? Buffer.byteLength(fixture) : 0);
  const totals = bundleContributions(code, map, fixtureBytes);
  assert.deepEqual(Object.fromEntries(totals), {
    '@scope/pkg': Buffer.byteLength(wrapped) + 1 + 4,
    'src/features/home': 2,
    'react-dom': 4,
    [UNMAPPED_CONTRIBUTOR]: Buffer.byteLength('/* license */') + 1 + Buffer.byteLength(fixtureLine) + 1 - Buffer.byteLength(fixture),
  });
  assert.equal([...totals.values()].reduce((sum, bytes) => sum + bytes, 0), Buffer.byteLength(code) - Buffer.byteLength(fixture));
  assert.deepEqual(Object.fromEntries(bundleContributions('x\ny', {sources: [], mappings: ''})), {[UNMAPPED_CONTRIBUTOR]: 3});
  assert.deepEqual(groupContributors(new Map([['@sentry/core', 5], ['@sentry/browser', 3], ['@revenuecat/purchases-js', 7], ['react', 1], ['src/core/ui', 7]])), [
    {name: '@sentry/*', bytes: 8},
    {name: '@revenuecat/purchases-js', bytes: 7},
    {name: 'src/core/ui', bytes: 7},
    {name: 'react', bytes: 1},
  ]);
});

test('server contributors add up every server bundle without fixture data', async (t) => {
  const {UNMAPPED_CONTRIBUTOR, serverContributors} = await checker;
  const directory = scratch(t);
  const fixture = '{v:2,overview:"A computer hacker learns the truth about reality"}';
  const fingerprints = new Map([[JSON.stringify({v: 2, overview: 'A computer hacker learns the truth about reality'}), ['fixtures/title.json']]]);
  const mapped = ['__d(function(g,r,i,a,m,e,d){m.exports=function(){}},1,[]);', `__d(function(g,r,i,a,m,e,d){m.exports=${fixture}},2,[]);`].join('\n');
  write(join(directory, 'server/_expo/functions/a.js'), mapped);
  write(join(directory, 'server/_expo/functions/a.js.map'), JSON.stringify({sources: ['/node_modules/@sentry/core/build/index.js'], mappings: encodeMappings([[[28, 0]], [[0]]])}));
  const unmapped = `__d(function(g,r,i,a,m,e,d){m.exports=${fixture}},2,[]);\nvar x=1;`;
  write(join(directory, 'server/_expo/functions/b.js'), unmapped);
  write(join(directory, 'server/_expo/routes.json'), '{}');
  const wrapper = Buffer.byteLength(mapped.split('\n')[1]) - Buffer.byteLength(fixture);
  assert.deepEqual(serverContributors(directory, fingerprints), [
    {name: UNMAPPED_CONTRIBUTOR, bytes: Buffer.byteLength(unmapped) - Buffer.byteLength(fixture) + wrapper},
    {name: '@sentry/core', bytes: Buffer.byteLength(mapped.split('\n')[0]) + 1},
  ]);
  assert.equal(serverContributors(directory, new Map()).find((entry) => entry.name === UNMAPPED_CONTRIBUTOR)!.bytes, Buffer.byteLength(unmapped) + Buffer.byteLength(mapped.split('\n')[1]));
});

test('the light theme passes only when every sampled frame paints the light surface until it settles', async () => {
  const {hexToRgb, themeFrameFailures, themeFramePhase} = await checker;
  assert.equal(hexToRgb('#F5F6F9'), 'rgb(245, 246, 249)');
  assert.equal(hexToRgb('F5F6F9'), null);
  assert.equal(themeFramePhase({root: false, hydrated: false}), 'before hydration');
  assert.equal(themeFramePhase({root: true, hydrated: false}), 'while hydrating');
  assert.equal(themeFramePhase({root: true, hydrated: true}), 'after hydration');
  const light = (t: number, hydrated: boolean) => ({t, root: hydrated, theme: 'light', surface: '#F5F6F9', background: 'rgb(245, 246, 249)', screen: 'rgb(245, 246, 249)', themeColor: '#f5f6f9', hydrated});
  const frames = [light(10, false), {...light(20, false), screen: null}, light(30, true), light(1100, true)];
  assert.deepEqual(themeFrameFailures(frames, 'light', '#F5F6F9'), []);
  const flash = [...frames.slice(0, 3), {...light(40, true), theme: 'dark', surface: '#0B0D13', background: 'rgb(11, 13, 19)'}, light(1100, true)];
  const [failure] = themeFrameFailures(flash, 'light', '#F5F6F9');
  assert.match(failure, /^1 of 5 frames were not light #F5F6F9; the first is frame 3 \(t = 40 ms, after hydration\), which painted/);
  assert.match(themeFrameFailures([{...light(5, false), screen: 'rgb(11, 13, 19)'}, ...frames], 'light', '#F5F6F9')[0], /frame 0 \(t = 5 ms, before hydration\)/);
  assert.match(themeFrameFailures([{...light(5, false), themeColor: '#0B0D13'}, ...frames], 'light', '#F5F6F9')[0], /^1 of 5 frames/);
  assert.deepEqual(themeFrameFailures([], 'light', '#F5F6F9'), ['no frame was recorded']);
  assert.deepEqual(themeFrameFailures(frames.slice(0, 2), 'light', '#F5F6F9'), ['no frame was sampled after hydration (2 frames)']);
  assert.deepEqual(themeFrameFailures(frames.slice(0, 3), 'light', '#F5F6F9'), ['sampling stopped 0 ms after hydration, before 1000 ms']);
  assert.deepEqual(themeFrameFailures(frames.slice(2), 'light', '#F5F6F9'), ['no frame was sampled before hydration (2 frames)']);
  const hydrating = [{...light(10, false), root: true, theme: 'dark', surface: '#0B0D13', background: 'rgb(11, 13, 19)'}, light(30, true), light(1100, true)];
  assert.deepEqual(themeFrameFailures(hydrating, 'light', '#F5F6F9').map((message) => message.replace(/, which painted .*$/, '')), [
    '1 of 3 frames were not light #F5F6F9; the first is frame 0 (t = 10 ms, while hydrating)',
    'no frame was sampled before hydration (3 frames)',
  ]);
});

test('before the welcome is confirmed, any scripted request, catalog or loader path and service host counts, and content files do not', async () => {
  const {SERVICE_HOSTS, WELCOME_KEY, WELCOME_LINES, apiRequests, serviceRequests} = await checker;
  const origin = 'http://127.0.0.1:4100';
  const quiet = [
    {url: `${origin}/title/movie/38698-the-matrix-resurrections`, type: 'Document'},
    {url: `${origin}/_expo/static/js/web/entry-abc.js`, type: 'Script'},
    {url: `${origin}/_expo/static/css/app.css`, type: 'Stylesheet'},
    {url: `${origin}/assets/fonts/archivo.ttf`, type: 'Font'},
    {url: `${origin}/api/v2/img/w780/poster.jpg`, type: 'Image'},
    {url: 'https://image.tmdb.org/t/p/w780/poster.jpg', type: 'Image'},
    {url: 'data:image/png;base64,AAAA', type: 'Image'},
  ];
  assert.deepEqual(serviceRequests(quiet, origin), []);
  const loud = [
    {url: `${origin}/api/v2/title/movie/38698/releases`, type: 'Fetch'},
    {url: `${origin}/_expo/loaders/title/movie/38698`, type: 'Other'},
    {url: `${origin}/__/firebase/init.json`, type: 'Other'},
    {url: `${origin}/api/v2/geo`, type: 'Other'},
    {url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/p/namespaces/firebase:fetch', type: 'Other'},
    {url: 'https://www.googletagmanager.com/gtag/js?id=G-1', type: 'Script'},
    {url: 'https://region1.google-analytics.com/g/collect', type: 'Ping'},
    {url: 'https://api.revenuecat.com/v1/subscribers/x', type: 'Other'},
    {url: 'https://o1.ingest.us.sentry.io/api/1/envelope/', type: 'Other'},
    {url: 'https://example.com/anything', type: 'XHR'},
  ];
  assert.deepEqual(serviceRequests(loud, origin), loud.map(({url}) => url));
  assert.deepEqual(apiRequests([...quiet, ...loud], origin), [`${origin}/api/v2/title/movie/38698/releases`]);
  assert.ok(SERVICE_HOSTS.includes('www.googletagmanager.com') && SERVICE_HOSTS.includes('*.googleapis.com') && SERVICE_HOSTS.includes('*.revenuecat.com'));
  assert.equal(WELCOME_KEY, 'v2.welcome');
  assert.deepEqual(WELCOME_LINES, ['Welcome to Yify', 'Yify is for adults aged 18 and over.', 'I am 18 or older', 'Usage analytics', 'Privacy policy', 'Terms and conditions', 'About Yify', 'Continue']);
});

test('client navigation needs the title in the first frame of the new screen and keeps it while the detail exists', async () => {
  const {clientNavigationVerdict, titleDetailPath} = await checker;
  const NAME = 'Blade Runner 2099';
  const home = {screens: 1, header: 'Home'};
  const title = {screens: 2, header: NAME};
  const missing = {screens: 2, header: 'Title not found | Title not found'};
  assert.equal(titleDetailPath('/title/tv/171802-blade-runner-2099'), '/api/v2/title/tv/171802');
  assert.equal(titleDetailPath('/title/movie/38698'), '/api/v2/title/movie/38698');
  assert.equal(titleDetailPath('/title/tv/1399-game-of-thrones/season/1'), null);
  assert.equal(titleDetailPath('/person/6384-keanu-reeves'), null);
  assert.deepEqual(clientNavigationVerdict([home, home, title, title], NAME, true), {first: 2, failures: [], notes: []});
  assert.deepEqual(clientNavigationVerdict([home, {screens: 2, header: ''}, title], NAME, true).failures, [`client navigation: the first title frame shows "" without "${NAME}"`]);
  assert.deepEqual(clientNavigationVerdict([home, home], NAME, true), {first: -1, failures: ['client navigation: the title screen never mounted'], notes: []});
  assert.deepEqual(clientNavigationVerdict([home, title, missing], NAME, true).failures, ['client navigation: title frame 2 lost the header text']);
  assert.deepEqual(clientNavigationVerdict([home, title, missing, missing], NAME, false), {
    first: 1,
    failures: [],
    notes: [`client navigation: the export has no detail for "${NAME}", so its not-found page ("Title not found | Title not found") replaced the header at frame 2`],
  });
  assert.deepEqual(clientNavigationVerdict([home, title, {screens: 2, header: ''}, missing], NAME, false).failures, ['client navigation: title frame 2 has no header text']);
  assert.deepEqual(clientNavigationVerdict([home, title, missing, title], NAME, false).failures, ['client navigation: the header text came back after the not-found page replaced it at frame 2']);
  assert.deepEqual(clientNavigationVerdict([home, missing, missing], NAME, false), {
    first: 1,
    failures: [],
    notes: [`client navigation: the export has no detail for "${NAME}", so its not-found page ("Title not found | Title not found") painted on the first title frame`],
  });
  assert.deepEqual(clientNavigationVerdict([home, missing, missing], NAME, true).failures, [`client navigation: the first title frame shows "Title not found | Title not found" without "${NAME}"`]);
  assert.deepEqual(clientNavigationVerdict([home, {screens: 2, header: ''}, missing], NAME, false).failures, [`client navigation: the first title frame shows "" without "${NAME}"`]);
  assert.deepEqual(clientNavigationVerdict([home, missing, title], NAME, false).failures, [`client navigation: the first title frame shows "Title not found | Title not found" without "${NAME}"`]);
});

test('the click-through follows the committed Home: hero and rail movies with title fixtures, and the show with TMDB artwork', async () => {
  const {clickThroughPlan, fixtureFile, movieExpectation, seasonExpectation, showExpectation} = await checker;
  const home = fixtureFile<CatalogHomeResponse>('home.json')!;
  const plan = clickThroughPlan();
  assert.deepEqual(plan.heroes, home.hero.map((item) => item.id));
  assert.equal((plan.heroes as (number | null)[]).includes(plan.rail), false);
  assert.deepEqual(plan.show, {id: 910001, imdbId: 'tt0910001'});
  const linked = [...new Set([...home.hero, ...home.rails.flatMap<MovieSummary | ShowSummary>((rail) => rail.items)].filter((item) => item.type === 'movie').map((item) => item.id))];
  for (const id of linked) {
    const expected = movieExpectation(id);
    assert.equal(expected.missing, null, `movie ${id}`);
    assert.equal(expected.heading, fixtureFile<MovieTitleResponse>(`title.movie.${id}.json`)!.title.title);
    assert.match(`/title/movie/${id}-${fixtureFile<MovieTitleResponse>(`title.movie.${id}.json`)!.title.slug}`, new RegExp(expected.pattern));
  }
  const show = showExpectation(910001, 'tt0910001');
  assert.equal(show.heading, 'Lantern Street');
  assert.deepEqual(show.artwork, ['/fixtureLanternStreetPoster.jpg', '/fixtureLanternStreetBackdrop.jpg']);
  assert.deepEqual(show.texts, ['A night-shift locksmith opens doors for strangers along one ']);
  for (const {season} of fixtureFile<ShowResponse>('title.tv.910001.json')!.show.seasons) {
    const expected = seasonExpectation(910001, season);
    assert.equal(expected.missing, null, `season ${season}`);
    assert.equal(expected.selectors.length, 1);
  }
  assert.equal(movieExpectation(1).missing, 'title.movie.1.json');
  assert.equal(seasonExpectation(910001, 9).missing, 'season.tv.910001.9.json');
  assert.deepEqual(clickThroughPlan(() => null), {heroes: [], rail: null, show: null});
});

test('a click-through step passes only on its own page: path, visible heading, content and artwork, never a not-found page', async () => {
  const {clickThroughVerdict, homeExpectation, movieExpectation, showExpectation, showsExpectation, titleApiErrors} = await checker;
  const movie = movieExpectation(38698);
  const name = movie.heading!;
  const page = {path: '/title/movie/38698-the-matrix', headings: [name], text: name, found: []};
  assert.deepEqual(clickThroughVerdict(movie, page), []);
  assert.deepEqual(clickThroughVerdict(movie, {...page, headings: ['Title not found']}), [`movie 38698: the visible level-1 headings are ["Title not found"], not "${name}"`]);
  assert.deepEqual(clickThroughVerdict(movie, {...page, headings: []}), ['movie 38698: no visible level-1 heading', `movie 38698: the visible level-1 headings are [], not "${name}"`]);
  assert.deepEqual(clickThroughVerdict(movie, {...page, path: '/title/movie/386980'}), ['movie 38698: the browser is at /title/movie/386980']);
  assert.deepEqual(clickThroughVerdict(movie, null), ['movie 38698: the page state could not be read']);
  assert.deepEqual(clickThroughVerdict(movieExpectation(1), page), ['movie 1: linked from the click-through but title.movie.1.json is not a fixture']);
  const show = showExpectation(910001, 'tt0910001');
  const showPage = {path: '/title/tv/910001', headings: ['Lantern Street'], text: `Overview ${show.texts[0]}`, found: []};
  assert.deepEqual(clickThroughVerdict(show, showPage, ['https://image.tmdb.org/t/p/w780/fixtureLanternStreetBackdrop.jpg']), []);
  assert.deepEqual(clickThroughVerdict(show, showPage, ['https://image.tmdb.org/t/p/w780/other.jpg']), ['show 910001: none of its artwork (/fixtureLanternStreetPoster.jpg, /fixtureLanternStreetBackdrop.jpg) was requested']);
  assert.deepEqual(clickThroughVerdict(show, {...showPage, text: 'Lantern Street'}, [`/api/v2/img/w342${show.artwork[0]}`]), [`show 910001: "${show.texts[0]}" is not on the page`]);
  const home = homeExpectation({heroes: [80691], rail: 80689, show: null});
  assert.deepEqual(home.selectors, ['a[href="/title/movie/80689"], a[href^="/title/movie/80689-"]']);
  assert.deepEqual(clickThroughVerdict(home, {path: '/', headings: [], text: '', found: home.selectors}), []);
  assert.deepEqual(clickThroughVerdict(home, {path: '/', headings: [], text: '', found: []}), [`Home: nothing matches ${home.selectors[0]}`]);
  const shows = showsExpectation();
  assert.deepEqual(clickThroughVerdict(shows, {path: '/shows', headings: ['Shows'], text: shows.texts[0], found: []}), []);
  assert.deepEqual(titleApiErrors([
    {url: 'http://127.0.0.1:1/api/v2/title/movie/23', status: 200},
    {url: 'http://127.0.0.1:1/api/v2/title/movie/1/releases', status: 404},
    {url: 'http://127.0.0.1:1/api/v2/find/tt9100001', status: 404},
    {url: 'http://127.0.0.1:1/api/v2/img/w342/a.jpg', status: 404},
  ]), ['/api/v2/title/movie/1/releases answered 404']);
});

test('the title error page passes with one visible H1 inside the alert, shown once, at every width', async () => {
  const {errorPageVerdict} = await checker;
  const TITLE = "Couldn't load this movie";
  const label = 'title error page at 390 px';
  assert.deepEqual(errorPageVerdict(label, {path: '/title/movie/1', headings: [TITLE], inAlert: true, occurrences: 1}), []);
  assert.deepEqual(errorPageVerdict(label, {path: '/title/movie/1', headings: [TITLE, TITLE], inAlert: false, occurrences: 0}), [`${label}: 2 visible level-1 headings ["${TITLE}","${TITLE}"], expected one`]);
  assert.deepEqual(errorPageVerdict(label, {path: '/title/movie/1', headings: [], inAlert: false, occurrences: 0}), [`${label}: 0 visible level-1 headings [], expected one`]);
  assert.deepEqual(errorPageVerdict(label, {path: '/title/movie/1', headings: [TITLE], inAlert: false, occurrences: 2}), [`${label}: the level-1 heading "${TITLE}" is outside the alert`, `${label}: "${TITLE}" shows 2 times on the page`]);
  assert.deepEqual(errorPageVerdict(label, null), [`${label}: the error page never rendered`]);
});

test('the guide check needs the guide itself within one redirect, not Home or another page', async () => {
  const {GUIDE_PAGE, guideFailures} = await checker;
  const guide = readFileSync(join(import.meta.dirname, '../../public/guide.html'), 'utf8');
  assert.deepEqual(GUIDE_PAGE, {paths: ['/guide', '/guide/', '/guide.html'], title: 'How Yify works · Yify', canonical: 'https://yify.expo.app/guide.html', widths: [1280, 390]});
  assert.deepEqual(guideFailures('/guide', {status: 200, contentType: 'text/html; charset=UTF-8', html: guide}), []);
  assert.deepEqual(guideFailures('/guide', {status: 200, contentType: 'text/html', html: TITLE_HTML}), [
    '/guide: reached "The Matrix (1999) — trailer, cast & where to watch | Yify", expected the guide "How Yify works · Yify"',
    '/guide: the page has no canonical link to https://yify.expo.app/guide.html',
  ]);
  assert.deepEqual(guideFailures('/guide/', {status: 301, contentType: 'text/html', html: ''}), ['/guide/: expected the guide as a 200 HTML page within one redirect, received 301 text/html']);
  assert.deepEqual(guideFailures('/guide.html', {status: 200, contentType: '', html: guide}), ['/guide.html: expected the guide as a 200 HTML page within one redirect, received 200 without a content type']);
});

test('the public page check reads every legal page and the licenses page with its own title and .html canonical', async () => {
  const {PUBLIC_PAGES, publicPageFailures} = await checker;
  assert.deepEqual(PUBLIC_PAGES.map((page) => [page.path, page.title, page.canonical]), [
    ['/privacy.html', 'Privacy Policy · Yify', 'https://yify.expo.app/privacy.html'],
    ['/terms.html', 'Terms of Use · Yify', 'https://yify.expo.app/terms.html'],
    ['/support.html', 'Plus and support · Yify', 'https://yify.expo.app/support.html'],
    ['/delete-account.html', 'Delete your account · Yify', 'https://yify.expo.app/delete-account.html'],
    ['/licenses.html', 'Open-source licenses · Yify', 'https://yify.expo.app/licenses.html'],
  ]);
  for (const page of PUBLIC_PAGES) {
    const html = readFileSync(join(import.meta.dirname, '../../public', page.path), 'utf8');
    assert.deepEqual(publicPageFailures(page, {status: 200, contentType: 'text/html; charset=UTF-8', html}), [], page.path);
  }
  const [privacy] = PUBLIC_PAGES;
  assert.deepEqual(publicPageFailures(privacy, {status: 200, contentType: 'text/html', html: TITLE_HTML}), [
    '/privacy.html: reached "The Matrix (1999) — trailer, cast & where to watch | Yify", expected "Privacy Policy · Yify"',
    '/privacy.html: the page has no canonical link to https://yify.expo.app/privacy.html',
  ]);
  assert.deepEqual(publicPageFailures(privacy, {status: 404, contentType: 'text/html', html: ''}), ['/privacy.html: expected a 200 HTML page, received 404 text/html']);
  assert.deepEqual(publicPageFailures(privacy, {status: 200, contentType: '', html: ''}), ['/privacy.html: expected a 200 HTML page, received 200 without a content type']);
});

test('the client scan bans the ads SDK, the server-only markers, the server stand-ins and the TMDB key read from its one server file', async () => {
  const {CLIENT_MARKERS, LEGAL_PAGES, NAV_WIDTHS, TMDB_KEY_FILE, tmdbPublicKey} = await checker;
  assert.deepEqual(CLIENT_MARKERS, ['api.themoviedb.org', 'TMDB_API_KEY', 'YIFY_API_FIXTURES', 'RNGoogleMobileAds', FIXTURE_FLAG, CLIENT_ONLY_MESSAGE, 'scripts/metro/']);
  assert.equal(TMDB_KEY_FILE, 'src/server/tmdb/key.ts');
  assert.match(tmdbPublicKey(), /^[0-9a-f]{32}$/);
  assert.equal(tmdbPublicKey("export const TMDB_PUBLIC_KEY = '0123456789abcdef0123456789abcdef';\n"), '0123456789abcdef0123456789abcdef');
  assert.throws(() => tmdbPublicKey('export const OTHER = 1;'), /src\/server\/tmdb\/key\.ts: no TMDB_PUBLIC_KEY constant/);
  assert.deepEqual([...LEGAL_PAGES], ['privacy.html', 'privacy/index.html']);
  assert.deepEqual(NAV_WIDTHS.map(({width, nav}) => `${width}:${nav}`), ['360:bar', '700:rail', '1280:header']);
});

test('the Home genre rail check fails a cold Home that asks for rails before scrolling or reaches beyond one screen', async () => {
  const {FIRST_GENRE_RAIL, GENRE_RAIL_REACH_SCREENS, genreRailVerdict, maxInFlight} = await checker;
  assert.equal(maxInFlight([]), 0);
  assert.equal(maxInFlight([{start: 1, end: 2}, {start: 2, end: 3}, {start: 3, end: 4}]), 1);
  assert.equal(maxInFlight([{start: 1, end: 3}, {start: 2, end: 4}]), 2);
  assert.equal(maxInFlight([{start: 1, end: null}, {start: 5, end: 6}]), 2);
  assert.equal(FIRST_GENRE_RAIL, 'Action');
  assert.equal(GENRE_RAIL_REACH_SCREENS, 2);
  const action = '?genre=action&page=1&sort=download_count';
  const adventure = '?genre=adventure&page=1&sort=download_count';
  const lazy = [
    {offset: 0, actionTop: null, requests: []},
    {offset: 400, actionTop: 2000, requests: []},
    {offset: 800, actionTop: 1500, requests: [action]},
    {offset: 1200, actionTop: null, requests: [action, adventure]},
  ];
  assert.deepEqual(genreRailVerdict(lazy, 800), {first: 2, failures: [], notes: ['Action was requested at scroll 800 px, when its heading came within 700 px below the fold']});
  assert.deepEqual(genreRailVerdict([{offset: 0, actionTop: null, requests: [action]}, ...lazy.slice(1)], 800).failures, [`the cold Home requested 1 genre rail page before any scroll (${action})`]);
  assert.deepEqual(genreRailVerdict(lazy.slice(0, 2), 800), {first: -1, failures: ['no genre rail was requested after scrolling to the end of Home'], notes: []});
  assert.deepEqual(genreRailVerdict([lazy[0], {offset: 400, actionTop: 2400, requests: [action]}], 800).failures, ['Action was requested at scroll 400 px while its heading was 1600 px below the fold, more than one screen away']);
  assert.deepEqual(genreRailVerdict([lazy[0], {offset: 400, actionTop: 900, requests: [adventure]}], 800).failures, [`the first genre request was ${adventure}, expected the first page of Action`]);
  assert.deepEqual(genreRailVerdict([lazy[0], {offset: 400, actionTop: null, requests: [action]}], 800).notes, ['the Action heading was not on the page when its rail was requested at scroll 400 px']);
  assert.deepEqual(genreRailVerdict(lazy, 800, 3).failures, ['3 genre rail requests were in flight at once; Home reads one page at a time']);
});
