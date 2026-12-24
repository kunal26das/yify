import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {HTML_CACHE} from '../../config/webHeaders.cjs';
import type {LiveWebResult} from '../../scripts/check-live-web.mts';

interface Answer {
  status?: number;
  type?: string;
  body?: string;
  headers?: Record<string, string>;
}

type Route = (request: IncomingMessage, host?: string) => Answer;

type Routes = Record<string, Route>;

interface SiteOptions {
  preview?: boolean;
  [path: string]: Route | boolean | undefined;
}

interface PageOptions {
  robots?: string | null;
  canonical?: string | null;
  share?: boolean;
}

interface ServeOptions {
  cache?: Map<string, Answer> | null;
  host?: string;
}

interface Site {
  origin: string;
  requests: string[];
}

const checker = import('../../scripts/check-live-web.mts');

const PREVIEW_ROBOTS = 'noindex, nofollow';
const CATALOG_HEADERS = {'cache-control': 'public, max-age=60, s-maxage=300', 'access-control-allow-origin': '*'};
const TITLE_PATH = '/title/movie/8462-avengers-infinity-war';
const REORDERED_HTML_CACHE = 's-maxage=600, public, stale-while-revalidate=600, max-age=0';
const LIMIT_PAGE = '<html><body>Worker exceeded CPU time limit.</body></html>';

function page(title: string, {robots = null, canonical = null, share = false}: PageOptions = {}): string {
  return [
    `<!DOCTYPE html><html><head><title>${title}</title>`,
    robots === null ? '' : `<meta name="robots" content="${robots}"/>`,
    canonical === null ? '' : `<link rel="canonical" href="${canonical}"/>`,
    share ? '<meta property="og:image" content="https://yify.expo.app/og-card.png"/>' : '',
    '</head><body><div id="root"></div></body></html>',
  ].join('');
}

const TEMPLATE = page('Movie | Yify', {robots: PREVIEW_ROBOTS, share: true});

function liveSite({preview = false, ...overrides}: SiteOptions = {}): Routes {
  const robotsHeader: Record<string, string> = preview ? {'x-robots-tag': PREVIEW_ROBOTS} : {};
  const html = (body: string, headers: Record<string, string> = {}): Answer => ({type: 'text/html; charset=utf-8', body, headers: {'cache-control': HTML_CACHE, ...robotsHeader, ...headers}});
  const titleHeaders = {'x-robots-tag': preview ? PREVIEW_ROBOTS : 'noindex'};
  const legal = (): Answer => ({type: 'text/html', body: page('Legal · Yify', {robots: preview ? PREVIEW_ROBOTS : null})});
  const moved = (location: string): Answer => ({status: 301, headers: {location}});
  return {
    '/api/v2/health': () => ({type: 'application/json', body: JSON.stringify({v: 2, ok: true, upstream: 'ok'})}),
    '/': () => html(page('Yify — find where to watch movies and TV', preview ? {robots: PREVIEW_ROBOTS} : {canonical: 'https://yify.expo.app/'})),
    '/title/movie/8462': () => html(TEMPLATE, titleHeaders),
    [TITLE_PATH]: () => html(TEMPLATE, titleHeaders),
    '/title/movie/999999999': () => html(TEMPLATE, titleHeaders),
    '/_expo/loaders/title/movie/8462': () => ({status: 404, ...html(page('Yify'))}),
    '/movie/8462': () => moved(TITLE_PATH),
    '/show/0069658': () => moved('/title/tv/69658'),
    '/movies': () => moved('/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc'),
    '/title/tv/69658': () => html(page('TV series | Yify', {robots: PREVIEW_ROBOTS, share: true}), titleHeaders),
    '/api/catalog/movies': () => ({type: 'application/json; charset=utf-8', body: JSON.stringify({movies: [{id: 1, title: 'A'}], pageNumber: 1, movieCount: 1, hasMore: false}), headers: CATALOG_HEADERS}),
    '/api/catalog/movie': () => ({type: 'application/json; charset=utf-8', body: JSON.stringify({id: 8462, title: 'A', torrents: [{quality: '1080p', seeds: 10, peers: 2}]}), headers: CATALOG_HEADERS}),
    '/api/subscriber-catalog/movies': () => ({status: 401, type: 'application/json; charset=utf-8', body: JSON.stringify({error: 'Sign in to access subscriber catalog data'}), headers: {'cache-control': 'private, no-store'}}),
    '/robots.txt': () => ({type: 'text/plain', body: 'User-agent: *\nAllow: /\nDisallow: /api/\n'}),
    '/app-ads.txt': () => ({type: 'text/plain', body: 'google.com, pub-2292299294214510, DIRECT, f08c47fec0942fa0\n'}),
    '/.well-known/assetlinks.json': () => ({type: 'application/json', body: '[]'}),
    '/build.json': () => ({type: 'application/json', body: `${JSON.stringify({build: '0123456789abcdef'.repeat(4)})}\n`}),
    '/privacy.html': legal,
    '/terms.html': legal,
    '/delete-account.html': legal,
    '/support.html': legal,
    '/licenses.html': legal,
    '/privacy': () => moved('/privacy/'),
    '/privacy/': legal,
    '/terms/': legal,
    '/delete-account/': legal,
    '/support/': legal,
    ...overrides as Routes,
  };
}

async function serve(t: TestContext, routes: Routes, {cache = null, host = 'self'}: ServeOptions = {}): Promise<Site> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url!);
    const key = cache === null ? null : request.url!;
    const route = routes[new URL(request.url!, 'http://127.0.0.1').pathname];
    let answer = key !== null && cache!.has(key) ? cache!.get(key)! : null;
    if (answer === null) {
      answer = route === undefined ? {status: 404, type: 'text/plain', body: 'Not Found'} : route(request, host);
      if (key !== null) cache!.set(key, answer);
    }
    const {status = 200, type, body = '', headers = {}} = answer;
    response.writeHead(status, type === undefined ? headers : {'content-type': type, ...headers});
    response.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  }));
  return {origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests};
}

function assertions(result: LiveWebResult): string[] {
  return result.failures.map((failure) => failure.assertion);
}

test('a healthy production origin passes every live assertion, with Home indexable and the legal pages, licenses included, indexable', async (t) => {
  const {checkLiveWeb, LIVE_LEGAL_FILES} = await checker;
  assert.deepEqual(LIVE_LEGAL_FILES, ['/privacy.html', '/terms.html', '/delete-account.html', '/support.html', '/licenses.html']);
  const site = await serve(t, liveSite());
  const result = await checkLiveWeb(site.origin);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.cpuLimited, []);
  assert.equal(result.counterpart, null);
  assert.ok(result.passed.length >= 40);
  assert.ok(result.passed.some((line) => line.endsWith('/ is indexable in production: no noindex in the robots meta or the X-Robots-Tag header, and the canonical https://yify.expo.app/')));
  for (const path of ['/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc', '/api/catalog/movies?v=2&page=1', '/api/catalog/movie?id=8462&v=2', '/api/subscriber-catalog/movies?v=2', '/build.json', '/privacy/', '/licenses.html', '/title/movie/8462']) {
    assert.ok(site.requests.includes(path), path);
  }
  assert.equal(site.requests.some((path) => path.startsWith('/?host-probe=')), false);
});

test('production fails when Home or a legal page is noindex or Home loses its canonical', async (t) => {
  const {checkLiveWeb} = await checker;
  const site = await serve(t, liveSite({
    '/': () => ({type: 'text/html', body: page('Yify — find where to watch movies and TV')}),
    '/licenses.html': () => ({type: 'text/html', body: page('Licenses · Yify', {robots: 'noindex'})}),
  }));
  assert.deepEqual(assertions(await checkLiveWeb(site.origin)), [
    'is indexable in production: no noindex in the robots meta or the X-Robots-Tag header, and the canonical https://yify.expo.app/',
    'is indexable in production',
  ]);
});

test('the preview is noindex,nofollow on every page, and host isolation holds when the edge keys its cache by host', async (t) => {
  const {checkLiveWeb} = await checker;
  const production = await serve(t, liveSite());
  const preview = await serve(t, liveSite({preview: true}));
  const result = await checkLiveWeb(preview.origin, {preview: true, counterpart: production.origin});
  assert.deepEqual(result.failures, []);
  assert.equal(result.counterpart, production.origin);
  const probes = [...production.requests, ...preview.requests].filter((path) => path.startsWith('/?host-probe='));
  assert.equal(probes.length, 4);
  assert.deepEqual(assertions(await checkLiveWeb(production.origin, {preview: true, counterpart: preview.origin})).slice(0, 5), [
    'is noindex, nofollow in the robots meta and the X-Robots-Tag header on the preview',
    'is indexable on the production host',
    'stays noindex, nofollow on the preview host right after the production host answered the same URL, so the edge keys its cache by host',
    'is noindex, nofollow on the preview host',
    'stays indexable on the production host right after the preview host answered the same URL, so the preview\'s noindex never reaches production',
  ]);
  assert.deepEqual(assertions(await checkLiveWeb(preview.origin, {counterpart: null})).slice(0, 1), [
    'is indexable in production: no noindex in the robots meta or the X-Robots-Tag header, and the canonical https://yify.expo.app/',
  ]);
});

test('an edge cache keyed only by path, shared between the hosts, fails both host-isolation probes', async (t) => {
  const {checkLiveWeb} = await checker;
  const shared = new Map<string, Answer>();
  const production = await serve(t, liveSite(), {cache: shared});
  const preview = await serve(t, liveSite({preview: true}), {cache: shared});
  const failures = (await checkLiveWeb(preview.origin, {preview: true, counterpart: production.origin})).failures.filter((failure) => failure.url.includes('host-probe='));
  assert.deepEqual(failures.map((failure) => `${new URL(failure.url).port === new URL(preview.origin).port ? 'preview' : 'production'}: ${failure.assertion.split(',')[0]}`), [
    'preview: stays noindex',
    'production: stays indexable on the production host right after the preview host answered the same URL',
  ]);
});

test('Cache-Control compares as a set of directives in any order, and a missing directive fails', async (t) => {
  const {checkLiveWeb} = await checker;
  const titleHeaders = {'cache-control': REORDERED_HTML_CACHE, 'x-robots-tag': 'noindex'};
  const reordered = await serve(t, liveSite({
    [TITLE_PATH]: () => ({type: 'text/html', body: TEMPLATE, headers: titleHeaders}),
    '/api/catalog/movies': () => ({type: 'application/json', body: JSON.stringify({movies: [{id: 1}]}), headers: {'cache-control': 's-maxage=300, max-age=60, public', 'access-control-allow-origin': '*'}}),
    '/api/subscriber-catalog/movies': () => ({status: 401, type: 'application/json', body: JSON.stringify({error: 'Sign in to access subscriber catalog data'}), headers: {'cache-control': 'no-store, private'}}),
  }));
  assert.deepEqual((await checkLiveWeb(reordered.origin)).failures, []);
  const short = await serve(t, liveSite({[TITLE_PATH]: () => ({type: 'text/html', body: TEMPLATE, headers: {'cache-control': 'public, s-maxage=600', 'x-robots-tag': 'noindex'}})}));
  assert.deepEqual(assertions(await checkLiveWeb(short.origin)), [`has the Cache-Control directives ${HTML_CACHE}, in any order`]);
});

test('a movie page must be the noindex template with the generic share card, never a server-rendered title', async (t) => {
  const {checkLiveWeb} = await checker;
  const rendered = page('Avengers: Infinity War (2018) | Yify', {robots: PREVIEW_ROBOTS, canonical: `https://yify.expo.app${TITLE_PATH}`, share: true});
  const server = await serve(t, liveSite({[TITLE_PATH]: () => ({type: 'text/html', body: rendered, headers: {'cache-control': HTML_CACHE, 'x-robots-tag': 'noindex'}})}));
  assert.deepEqual(assertions(await checkLiveWeb(server.origin)).slice(0, 1), ['is the "Movie | Yify" template with the generic share card, and no canonical or JSON-LD']);
  const header = await serve(t, liveSite({[TITLE_PATH]: () => ({type: 'text/html', body: TEMPLATE, headers: {'cache-control': HTML_CACHE}})}));
  assert.deepEqual(assertions(await checkLiveWeb(header.origin)), ['is noindex in the robots meta and the X-Robots-Tag header']);
  const redirect = await serve(t, liveSite({'/title/movie/8462': () => ({status: 301, headers: {location: TITLE_PATH}})}));
  assert.deepEqual(assertions(await checkLiveWeb(redirect.origin)), ['answers 200 with the "Movie | Yify" template and no redirect; the page replaces the URL with the canonical slug in place']);
  const serverNotFound = await serve(t, liveSite({'/title/movie/999999999': () => ({status: 404, type: 'text/html', body: page('Yify')}), '/_expo/loaders/title/movie/8462': () => ({type: 'application/json', body: 'null'})}));
  assert.deepEqual(assertions(await checkLiveWeb(serverNotFound.origin)), [
    'answers the noindex "Movie | Yify" template; the page shows not-found once the catalog answers',
    'is the 404 not-found page; no page has a loader',
  ]);
});

test('a page that answers a JSON Accept differently fails, and so does an edge that then serves that variant to everyone', async (t) => {
  const {checkLiveWeb} = await checker;
  const variant = (request: IncomingMessage): Answer => ({type: 'text/html', body: request.headers.accept?.includes('application/json') ? page('Yify') : TEMPLATE, headers: {'cache-control': HTML_CACHE, 'x-robots-tag': 'noindex'}});
  const negotiating = await serve(t, liveSite({[TITLE_PATH]: variant}));
  assert.deepEqual(assertions(await checkLiveWeb(negotiating.origin)), [
    'answers the same HTML bytes with Accept: application/json, text/plain, */*',
    'answers the same HTML bytes with Accept: application/json; pages have no JSON variant',
  ]);
  const cache = new Map<string | undefined, Answer>();
  const site = liveSite({[TITLE_PATH]: variant});
  const cached = await serve(t, {...site, [TITLE_PATH]: (request) => {
    const key = request.url;
    if (!cache.has(key)) cache.set(key, variant(request));
    return cache.get(key)!;
  }});
  assert.deepEqual(assertions(await checkLiveWeb(cached.origin)), [
    'answers the same HTML bytes with Accept: application/json; pages have no JSON variant',
    'answers the same HTML bytes right after an Accept: application/json request for the same URL, so nothing an Accept header changes can reach the shared cache',
  ]);
});

test('a CPU-limit response is retried once and reported; a second one fails, classified as the CPU limit', async (t) => {
  const {checkLiveWeb} = await checker;
  const hits = new Map<string, number>();
  const limitedOnce = (path: string, times: number): Route => (request) => {
    const count = (hits.get(path) ?? 0) + 1;
    hits.set(path, count);
    return count <= times ? {status: 504, type: 'text/html', body: LIMIT_PAGE} : liveSite()[path](request);
  };
  const site = await serve(t, liveSite({'/': limitedOnce('/', 1), '/title/tv/69658': limitedOnce('/title/tv/69658', 4)}));
  const result = await checkLiveWeb(site.origin, {retryDelayMs: 0});
  assert.deepEqual(result.cpuLimited.map((url) => new URL(url).pathname), ['/', '/title/tv/69658', '/title/tv/69658']);
  assert.deepEqual(result.failures.map((failure) => `${new URL(failure.url).pathname} ${failure.status}: ${failure.assertion.split(' (took')[0]}`), [
    '/title/tv/69658 504 CPU limit: is 200 with X-Robots-Tag noindex',
    '/title/tv/69658 504 CPU limit: answers 200 on a cold edge within 5000 ms',
  ]);
});

test('the live checks request no EZTV-backed route, so the cold-cache EZTV 502s the v1 contract retries after a deploy cannot fail them', async (t) => {
  const {checkLiveWeb} = await checker;
  const {COLD_UPSTREAM_RETRY} = await import('../../scripts/check-legacy-contract.mts');
  const production = await serve(t, liveSite());
  const preview = await serve(t, liveSite({preview: true}));
  assert.deepEqual((await checkLiveWeb(production.origin)).failures, []);
  assert.deepEqual((await checkLiveWeb(preview.origin, {preview: true, counterpart: production.origin})).failures, []);
  const eztvBacked = new RegExp(`^/api/(?:catalog|subscriber-catalog)/(?:${COLD_UPSTREAM_RETRY.endpoints.join('|')})\\b|^/api/v2/shows\\b|^/api/v2/title/tv/`);
  const requested = [...production.requests, ...preview.requests];
  assert.ok(requested.includes('/api/catalog/movies?v=2&page=1') && requested.includes('/title/tv/69658'));
  assert.ok(['/api/catalog/shows?limit=20', '/api/catalog/episodes?imdbId=tt0944947', '/api/v2/shows?page=2', '/api/v2/title/tv/69658/season/1'].every((path) => eztvBacked.test(path)));
  assert.deepEqual(requested.filter((path) => eztvBacked.test(path)), []);
});

test('the cold show load must fit its allowance, which covers the 1.8 to 2.9 s cold loads seen before', async (t) => {
  const {checkLiveWeb, LIVE_SHOW_COLD_ALLOWANCE_MS} = await checker;
  assert.equal(LIVE_SHOW_COLD_ALLOWANCE_MS, 5000);
  let clock = 0;
  let cost = 2900;
  const site = await serve(t, liveSite({'/title/tv/69658': (request) => {
    if (request.url!.includes('cold-probe=')) clock += cost;
    return liveSite()['/title/tv/69658'](request);
  }}));
  const now = () => clock;
  const passed = await checkLiveWeb(site.origin, {now});
  assert.deepEqual(passed.failures, []);
  assert.ok(passed.passed.some((line) => /\/title\/tv\/69658\?cold-probe=\S+ answers 200 on a cold edge within 5000 ms \(took 2900 ms\)$/.test(line)));
  cost = 5001;
  assert.deepEqual(assertions(await checkLiveWeb(site.origin, {now})), ['answers 200 on a cold edge within 5000 ms (took 5001 ms)']);
});

test('each failure names the URL, the status and the failed assertion', async (t) => {
  const {checkLiveWeb} = await checker;
  const site = await serve(t, liveSite({
    '/api/v2/health': () => ({type: 'application/json', body: JSON.stringify({v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'env'})}),
    '/movie/8462': () => ({status: 301, headers: {location: `https://yify--v2.expo.app${TITLE_PATH}`}}),
    '/show/0069658': () => ({status: 301, headers: {location: '/title/tv/0069658'}}),
    '/title/tv/69658': () => ({type: 'text/html', body: page('TV series | Yify')}),
    '/api/catalog/movies': () => ({type: 'application/json', body: JSON.stringify({data: {movies: [{torrents: [{hash: 'x', seeds: 1}]}]}})}),
    '/api/catalog/movie': () => ({type: 'application/json', body: JSON.stringify({id: 8462, torrents: []}), headers: CATALOG_HEADERS}),
    '/api/subscriber-catalog/movies': () => ({status: 404, type: 'text/plain', body: 'Not Found'}),
    '/app-ads.txt': () => ({type: 'text/plain', body: 'google.com, pub-1, DIRECT\n'}),
    '/build.json': () => ({status: 404, type: 'text/html', body: page('Yify')}),
    '/terms/': () => ({status: 301, headers: {location: '/terms/index/'}}),
  }));
  const {failures} = await checkLiveWeb(site.origin);
  const byUrl = failures.map((failure) => `${new URL(failure.url).pathname}${new URL(failure.url).search} ${failure.status}: ${failure.assertion}`);
  assert.deepEqual(byUrl, [
    '/api/v2/health 200: is 200 with {"v":2,"ok":true,"upstream":"ok"}',
    '/movie/8462 301: answers 301 to /title/movie/8462-avengers-infinity-war, or /title/movie/8462 when the lookup misses its budget',
    '/show/0069658 301: answers 301 with the relative Location /title/tv/69658',
    '/title/tv/69658 200: is 200 with X-Robots-Tag noindex',
    '/api/catalog/movies?v=2&page=1 200: is 200 JSON with a movies list',
    '/api/catalog/movies?v=2&page=1 200: carries the Cache-Control directives public, max-age=60, s-maxage=300 and Access-Control-Allow-Origin *',
    '/api/catalog/movies?v=2&page=1 200: contains none of "hash", "url", "magnetUrl", magnet:, urn:btih:',
    '/api/catalog/movie?id=8462&v=2 200: is 200 with the v1 torrent metadata',
    '/api/subscriber-catalog/movies?v=2 404: is the v1 sign-in 401 with the Cache-Control directives private, no-store',
    '/app-ads.txt 200: contains pub-2292299294214510',
    '/build.json 404: is 200 with the build identifier the deploy waits for',
    '/terms/index/ 404: reaches a 200 page from /terms/ in at most one redirect',
    '/movie/8462 301: Location https://yify--v2.expo.app/title/movie/8462-avengers-infinity-war starts with / or https://yify.expo.app/',
  ]);
});

test('an unreachable origin reports network errors instead of throwing', async () => {
  const {checkLiveWeb} = await checker;
  const closed = createServer();
  closed.listen(0, '127.0.0.1');
  await once(closed, 'listening');
  const origin = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
  await new Promise((done) => closed.close(done));
  const {failures, passed} = await checkLiveWeb(origin);
  assert.deepEqual(passed, []);
  assert.ok(failures.length > 10);
  assert.ok(failures.every((failure) => failure.status === 'network error' || failure.status === undefined));
});

test('origins and arguments are validated', async () => {
  const {checkLiveWeb, parseLiveArguments} = await checker;
  await assert.rejects(checkLiveWeb('http://yify.expo.app'), /--origin must use https/);
  await assert.rejects(checkLiveWeb('https://yify.expo.app/yify/'), /--origin must be a bare origin/);
  await assert.rejects(checkLiveWeb('yify.expo.app'), /--origin must be an absolute URL/);
  await assert.rejects(checkLiveWeb('https://yify--v2.expo.app', {preview: true, counterpart: 'http://yify.expo.app'}), /--counterpart must use https/);
  assert.deepEqual(parseLiveArguments(['--origin', 'https://yify.expo.app']), {origin: 'https://yify.expo.app', preview: false});
  assert.deepEqual(parseLiveArguments(['--origin', 'https://yify--v2.expo.app', '--preview']), {origin: 'https://yify--v2.expo.app', preview: true});
  assert.deepEqual(parseLiveArguments(['--origin', 'https://yify.expo.app', '--counterpart', 'https://yify--v2.expo.app']), {origin: 'https://yify.expo.app', preview: false, counterpart: 'https://yify--v2.expo.app'});
  assert.equal(parseLiveArguments([]), null);
  assert.equal(parseLiveArguments(['--preview']), null);
  assert.equal(parseLiveArguments(['--origin']), null);
  assert.equal(parseLiveArguments(['--origin', 'https://yify.expo.app', '--counterpart']), null);
  assert.equal(parseLiveArguments(['--origin', 'https://yify.expo.app', '--prod']), null);
});
