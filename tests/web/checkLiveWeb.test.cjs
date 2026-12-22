const assert = require('node:assert/strict');
const {once} = require('node:events');
const {createServer} = require('node:http');
const {test} = require('node:test');
const {HTML_CACHE} = require('../../config/webHeaders.cjs');

const checker = import('../../scripts/check-live-web.mjs');

const PAGE = '<!DOCTYPE html><html><head><title>Page</title></head><body>Privacy</body></html>';
const CATALOG_HEADERS = {'cache-control': 'public, max-age=60, s-maxage=300', 'access-control-allow-origin': '*'};
const TITLE_PATH = '/title/movie/8462-avengers-infinity-war';
const NOINDEX = {'x-robots-tag': 'noindex'};

function titleHtml(jsonLd = true, robots = 'noindex, nofollow') {
  return [
    '<!DOCTYPE html><html><head><title>Avengers: Infinity War (2018) | Yify</title>',
    robots ? `<meta name="robots" content="${robots}"/>` : '',
    `<link rel="canonical" href="https://yify.expo.app${TITLE_PATH}"/></head>`,
    '<body>',
    jsonLd ? '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Movie","name":"Avengers: Infinity War"}</script>' : '',
    '</body></html>',
  ].join('');
}

function renderTitle(request) {
  return titleHtml(request.headers.accept !== 'application/json');
}

function renderHome(request, preview) {
  const indexable = !preview || request.headers['x-forwarded-host'] === 'yify.expo.app';
  return `<!DOCTYPE html><html><head><title>Yify — find where to watch movies and TV</title>${indexable ? '' : '<meta name="robots" content="noindex, nofollow"/>'}</head><body></body></html>`;
}

function liveSite({preview = false, ...overrides} = {}) {
  const html = (body, headers = {}) => ({type: 'text/html; charset=utf-8', body, headers});
  const moved = (location) => ({status: 301, headers: {location}});
  return {
    '/api/v2/health': () => ({type: 'application/json', body: JSON.stringify({v: 2, ok: true, upstream: 'ok'})}),
    '/': (request) => html(renderHome(request, preview)),
    '/title/movie/8462': () => moved(TITLE_PATH),
    [TITLE_PATH]: (request) => html(renderTitle(request), {'cache-control': HTML_CACHE, ...NOINDEX}),
    '/title/movie/999999999': () => ({status: 404, type: 'text/html', body: PAGE}),
    '/_expo/loaders/title/movie/8462': () => ({type: 'application/json', body: 'null', headers: {'cache-control': 'no-store'}}),
    '/movie/8462': () => moved(TITLE_PATH),
    '/show/0069658': () => moved('/title/tv/69658'),
    '/movies': () => moved('/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc'),
    '/title/tv/69658': () => html(PAGE, NOINDEX),
    '/api/catalog/movies': () => ({type: 'application/json; charset=utf-8', body: JSON.stringify({movies: [{id: 1, title: 'A'}], pageNumber: 1, movieCount: 1, hasMore: false}), headers: CATALOG_HEADERS}),
    '/api/catalog/movie': () => ({type: 'application/json; charset=utf-8', body: JSON.stringify({id: 8462, title: 'A', torrents: [{quality: '1080p', seeds: 10, peers: 2}]}), headers: CATALOG_HEADERS}),
    '/api/subscriber-catalog/movies': () => ({status: 401, type: 'application/json; charset=utf-8', body: JSON.stringify({error: 'Sign in to access subscriber catalog data'}), headers: {'cache-control': 'private, no-store'}}),
    '/robots.txt': () => ({type: 'text/plain', body: 'User-agent: *\nAllow: /\nDisallow: /api/\n'}),
    '/app-ads.txt': () => ({type: 'text/plain', body: 'google.com, pub-2292299294214510, DIRECT, f08c47fec0942fa0\n'}),
    '/.well-known/assetlinks.json': () => ({type: 'application/json', body: '[]'}),
    '/privacy.html': () => html(PAGE),
    '/terms.html': () => html(PAGE),
    '/delete-account.html': () => html(PAGE),
    '/support.html': () => html(PAGE),
    '/privacy': () => moved('/privacy/'),
    '/privacy/': () => html(PAGE),
    '/terms/': () => html(PAGE),
    '/delete-account/': () => html(PAGE),
    '/support/': () => html(PAGE),
    ...overrides,
  };
}

async function serve(t, routes) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    const route = routes[new URL(request.url, 'http://127.0.0.1').pathname];
    if (route === undefined) {
      response.writeHead(404, {'content-type': 'text/plain'});
      response.end('Not Found');
      return;
    }
    const {status = 200, type, body = '', headers = {}} = route(request);
    response.writeHead(status, type === undefined ? headers : {'content-type': type, ...headers});
    response.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  }));
  return {origin: `http://127.0.0.1:${server.address().port}`, requests};
}

test('a healthy production origin passes every C6.2 assertion', async (t) => {
  const {checkLiveWeb} = await checker;
  const site = await serve(t, liveSite());
  const result = await checkLiveWeb(site.origin);
  assert.deepEqual(result.failures, []);
  assert.ok(result.passed.length >= 30);
  assert.ok(site.requests.includes('/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc'));
  assert.ok(site.requests.includes('/api/catalog/movies?v=2&page=1'));
  assert.ok(site.requests.includes('/api/catalog/movie?id=8462&v=2'));
  assert.ok(site.requests.includes('/api/subscriber-catalog/movies?v=2'));
  assert.ok(site.requests.includes('/privacy/'));
});

test('Home is noindex, nofollow only on the preview alias, and the movie page is noindex on both', async (t) => {
  const {checkLiveWeb} = await checker;
  const preview = await serve(t, liveSite({preview: true}));
  assert.deepEqual((await checkLiveWeb(preview.origin, {preview: true})).failures, []);
  const production = await checkLiveWeb(preview.origin);
  assert.deepEqual(production.failures.map((failure) => failure.assertion), ['has no noindex in production']);
  const indexable = await serve(t, liveSite());
  assert.deepEqual((await checkLiveWeb(indexable.origin, {preview: true})).failures.map((failure) => failure.assertion), [
    'is noindex,nofollow on the preview alias',
    'stays noindex,nofollow right after an X-Forwarded-Host: yify.expo.app request for the same URL, so the forwarded host never leaks into the shared cache',
  ]);
});

test('an indexable movie page fails in production and on the preview alias', async (t) => {
  const {checkLiveWeb} = await checker;
  const meta = await serve(t, liveSite({[TITLE_PATH]: (request) => ({type: 'text/html', body: titleHtml(request.headers.accept !== 'application/json', null), headers: {'cache-control': HTML_CACHE, ...NOINDEX}})}));
  assert.deepEqual((await checkLiveWeb(meta.origin)).failures.map((failure) => failure.assertion), ['is noindex in the robots meta and the X-Robots-Tag header']);
  const header = await serve(t, liveSite({preview: true, [TITLE_PATH]: (request) => ({type: 'text/html', body: renderTitle(request), headers: {'cache-control': HTML_CACHE}})}));
  assert.deepEqual((await checkLiveWeb(header.origin, {preview: true})).failures.map((failure) => failure.assertion), ['is noindex in the robots meta and the X-Robots-Tag header']);
});

test('a document asked for with an API-client Accept must be the full page', async (t) => {
  const {checkLiveWeb} = await checker;
  const site = await serve(t, liveSite({
    [TITLE_PATH]: (request) => ({type: 'text/html', body: titleHtml(!request.headers.accept?.includes('application/json')), headers: {'cache-control': HTML_CACHE, ...NOINDEX}}),
  }));
  const {failures} = await checkLiveWeb(site.origin);
  assert.deepEqual(failures.map((failure) => failure.assertion), ['is the full document (canonical link and Movie JSON-LD) with Accept: application/json, text/plain, */*']);
});

test('on the preview alias, an edge cache keyed only by URL fails both cache-isolation probes', async (t) => {
  const {checkLiveWeb} = await checker;
  const cached = new Map();
  const byUrl = (render, headers) => (request) => {
    if (!cached.has(request.url)) cached.set(request.url, render(request));
    return {type: 'text/html', body: cached.get(request.url), headers};
  };
  const site = await serve(t, liveSite({
    preview: true,
    '/': byUrl((request) => renderHome(request, true), {}),
    [TITLE_PATH]: byUrl(renderTitle, {'cache-control': HTML_CACHE, ...NOINDEX}),
  }));
  const {failures} = await checkLiveWeb(site.origin, {preview: true});
  assert.deepEqual(failures.map((failure) => `${new URL(failure.url).search.split('=')[0]} ${failure.assertion}`), [
    '?accept-probe still has the Movie JSON-LD right after an Accept: application/json request for the same URL, so the edge cache never serves the loader-less HTML to every client',
    '?host-probe stays noindex,nofollow right after an X-Forwarded-Host: yify.expo.app request for the same URL, so the forwarded host never leaks into the shared cache',
  ]);
  assert.ok(site.requests.filter((url) => url.includes('-probe=')).length === 4);
});

test('each failure names the URL, the status and the failed assertion', async (t) => {
  const {checkLiveWeb} = await checker;
  const site = await serve(t, liveSite({
    '/api/v2/health': () => ({type: 'application/json', body: JSON.stringify({v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'env'})}),
    '/title/movie/8462': () => ({status: 301, headers: {location: `https://yify--v2.expo.app${TITLE_PATH}`}}),
    '/movie/8462': () => ({status: 200, type: 'text/html', body: PAGE}),
    '/show/0069658': () => ({status: 301, headers: {location: '/title/tv/0069658'}}),
    '/title/tv/69658': () => ({type: 'text/html', body: PAGE}),
    '/api/catalog/movies': () => ({type: 'application/json', body: JSON.stringify({data: {movies: [{torrents: [{hash: 'x', seeds: 1}]}]}})}),
    '/api/catalog/movie': () => ({type: 'application/json', body: JSON.stringify({id: 8462, torrents: []}), headers: CATALOG_HEADERS}),
    '/api/subscriber-catalog/movies': () => ({status: 404, type: 'text/plain', body: 'Not Found'}),
    '/app-ads.txt': () => ({type: 'text/plain', body: 'google.com, pub-1, DIRECT\n'}),
    '/terms/': () => ({status: 301, headers: {location: '/terms/index/'}}),
  }));
  const {failures} = await checkLiveWeb(site.origin);
  const byUrl = failures.map((failure) => `${new URL(failure.url).pathname}${new URL(failure.url).search} ${failure.status}: ${failure.assertion}`);
  assert.deepEqual(byUrl, [
    '/api/v2/health 200: is 200 with {"v":2,"ok":true,"upstream":"ok"}',
    '/title/movie/8462 301: answers 301 with the relative Location /title/movie/8462-avengers-infinity-war',
    '/movie/8462 200: answers 301 to /title/movie/8462-avengers-infinity-war, or /title/movie/8462 when the lookup misses its budget',
    '/show/0069658 301: answers 301 with the relative Location /title/tv/69658',
    '/title/tv/69658 200: is 200 with X-Robots-Tag noindex',
    '/api/catalog/movies?v=2&page=1 200: is 200 JSON with a movies list',
    '/api/catalog/movies?v=2&page=1 200: carries Cache-Control public, max-age=60, s-maxage=300 and Access-Control-Allow-Origin *',
    '/api/catalog/movies?v=2&page=1 200: contains none of "hash", "url", "magnetUrl", magnet:, urn:btih:',
    '/api/catalog/movie?id=8462&v=2 200: is 200 with the v1 torrent metadata',
    '/api/subscriber-catalog/movies?v=2 404: is the v1 sign-in 401 with Cache-Control private, no-store',
    '/app-ads.txt 200: contains pub-2292299294214510',
    '/terms/index/ 404: reaches a 200 page from /terms/ in at most one redirect',
    '/title/movie/8462 301: Location https://yify--v2.expo.app/title/movie/8462-avengers-infinity-war starts with / or https://yify.expo.app/',
  ]);
});

test('an unreachable origin reports network errors instead of throwing', async () => {
  const {checkLiveWeb} = await checker;
  const closed = createServer();
  closed.listen(0, '127.0.0.1');
  await once(closed, 'listening');
  const origin = `http://127.0.0.1:${closed.address().port}`;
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
  assert.deepEqual(parseLiveArguments(['--origin', 'https://yify.expo.app']), {origin: 'https://yify.expo.app', preview: false});
  assert.deepEqual(parseLiveArguments(['--origin', 'https://yify--v2.expo.app', '--preview']), {origin: 'https://yify--v2.expo.app', preview: true});
  assert.equal(parseLiveArguments([]), null);
  assert.equal(parseLiveArguments(['--preview']), null);
  assert.equal(parseLiveArguments(['--origin']), null);
  assert.equal(parseLiveArguments(['--origin', 'https://yify.expo.app', '--prod']), null);
});
