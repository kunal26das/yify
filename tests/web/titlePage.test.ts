import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {UpstreamError} from '@/server/http/upstream';
import {isLoaderDataRequest, loadForDocument, parseIdParam} from '@/server/seo/page';
import {ENFORCED_CSP} from '@/server/seo/securityHeaders';
import {movieLoader, movieMetadata, SHOW_METADATA_MS, showMetadata} from '@/server/seo/titlePage';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';

const DEPLOYMENT = 'https://yify-v2-abc123.expo.app';
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const API_CLIENT_ACCEPT = 'application/json, text/plain, */*';
const CANONICAL = '/title/movie/38698-the-matrix-resurrections';

let upstreams: Upstreams | null = null;
let clock: FakeClock | null = null;

beforeEach(() => {
  process.env.YIFY_API_FIXTURES = '1';
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  clock?.restore();
  clock = null;
  delete process.env.YIFY_API_FIXTURES;
});

function documentRequest(path: string, signal?: AbortSignal, accept = BROWSER_ACCEPT): Request {
  return new Request(`${DEPLOYMENT}${path}`, {headers: {accept}, signal});
}

function apiClientRequest(path: string): Request {
  return documentRequest(path, undefined, API_CLIENT_ACCEPT);
}

function loaderRequest(path: string, signal?: AbortSignal): Request {
  return new Request(`${DEPLOYMENT}/_expo/loaders${path}`, {headers: {accept: 'application/json'}, signal});
}

async function thrown(promise: Promise<unknown>): Promise<Response> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
  assert.fail('expected a thrown Response');
}

test('loader-data requests answer null with no-store at once, without a catalog call', async () => {
  upstreams = stubUpstreams();
  const aborted = AbortSignal.abort();
  for (const id of ['38698', '999999999', 'not-an-id', '38698-the-matrix-resurrections']) {
    const result = await movieLoader(loaderRequest(`/title/movie/${id}`, aborted), {id});
    assert.ok(result instanceof Response);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(await result.json(), null);
  }
  assert.equal(upstreams.urls.length, 0);
});

test('only the exact Accept value that expo-router fetchLoader sends marks a loader-data request', () => {
  const withAccept = (accept: string | null) => new Request(`${DEPLOYMENT}/title/movie/38698`, accept === null ? {} : {headers: {accept}});
  for (const accept of ['application/json', ' Application/JSON ']) assert.equal(isLoaderDataRequest(withAccept(accept)), true, accept);
  for (const accept of [API_CLIENT_ACCEPT, 'application/json;q=0.9', 'text/html, application/json', BROWSER_ACCEPT, '*/*', '', null]) {
    assert.equal(isLoaderDataRequest(withAccept(accept)), false, String(accept));
  }
  assert.equal(isLoaderDataRequest(undefined), false);
});

test('a document request whose Accept lists application/json among others is still canonicalised and 404ed', async () => {
  const movie = await movieLoader(apiClientRequest(CANONICAL), {id: '38698-the-matrix-resurrections'});
  assert.ok(!(movie instanceof Response));
  assert.equal(movie.title.key, 'movie:38698');
  assert.equal(JSON.parse(movie.jsonLd)['@type'], 'Movie');
  for (const run of [
    () => movieLoader(apiClientRequest('/title/movie/38698'), {id: '38698'}),
    () => movieMetadata(apiClientRequest('/title/movie/38698'), {id: '38698'}),
  ]) {
    const redirect = await thrown(run());
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), CANONICAL);
  }
  for (const run of [
    () => movieLoader(apiClientRequest('/title/movie/999999999'), {id: '999999999'}),
    () => movieMetadata(apiClientRequest('/title/movie/999999999'), {id: '999999999'}),
    () => movieLoader(apiClientRequest('/title/movie/abc'), {id: 'abc'}),
    () => showMetadata(apiClientRequest('/title/tv/abc'), {id: 'abc'}),
  ]) {
    const missing = await thrown(run());
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('x-robots-tag'), 'noindex');
  }
});

test('metadata still canonicalises and 404s a document asked for with exactly application/json', async () => {
  const exact = (path: string) => documentRequest(path, undefined, 'application/json');
  const redirect = await thrown(movieMetadata(exact('/title/movie/38698'), {id: '38698'}));
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), CANONICAL);
  assert.equal((await thrown(movieMetadata(exact('/title/movie/999999999'), {id: '999999999'}))).status, 404);
  assert.equal((await thrown(showMetadata(exact('/title/tv/0'), {id: '0'}))).status, 404);
});

test('a movie document with a missing or stale slug gets a relative 301 to the canonical path; a show keeps any slug', async () => {
  for (const id of ['38698', '38698-matrix', '038698-the-matrix-resurrections', '38698-']) {
    const response = await thrown(movieLoader(documentRequest(`/title/movie/${id}`), {id}));
    assert.equal(response.status, 301, id);
    assert.equal(response.headers.get('location'), CANONICAL);
    assert.match(response.headers.get('cache-control') ?? '', /^public, max-age=\d+/);
  }
  const kept = await thrown(movieLoader(documentRequest('/title/movie/38698?utm_source=share'), {id: '38698'}));
  assert.equal(kept.headers.get('location'), `${CANONICAL}?utm_source=share`);
  assert.equal((await thrown(movieMetadata(documentRequest('/title/movie/38698'), {id: '38698'}))).status, 301);
  for (const id of ['910001', '910001-lantern-street', '910001-any-cosmetic-words']) {
    const head = await showMetadata(documentRequest(`/title/tv/${id}`), {id});
    assert.equal(head.alternates?.canonical, 'https://yify.expo.app/title/tv/910001', id);
  }
});

test('unknown ids and malformed params answer the static 404 page with v1 movie copy and title and its own security headers', async () => {
  for (const id of ['999999999', '2147483647', '2147483648-too-big', '12345678901', '0', 'abc', '38698-The-Matrix', '38698_the_matrix', '-38698', '']) {
    const response = await thrown(movieLoader(documentRequest(`/title/movie/${id}`), {id}));
    assert.equal(response.status, 404, id);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=300, s-maxage=3600');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('content-security-policy'), ENFORCED_CSP);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const html = await response.text();
    assert.match(html, /<title>Yify<\/title>/);
    assert.match(html, /<h1>Couldn&#39;t load this movie<\/h1>/);
    assert.match(html, /<p>This movie is no longer available in the catalog\.<\/p>/);
    assert.ok(html.includes(`<a href="/title/movie/${id}">Try again</a><a href="/">Go to Home</a>`), id);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(html, /Not found ·|We couldn|Search/);
    assert.doesNotMatch(html, /<script/);
  }
  const query = await thrown(movieMetadata(documentRequest('/title/movie/999999999?ref=share'), {id: '999999999'}));
  assert.ok((await query.text()).includes('<a href="/title/movie/999999999?ref=share">Try again</a>'));
  const show = await thrown(showMetadata(documentRequest('/title/tv/abc'), {id: 'abc'}));
  assert.equal(show.status, 404);
  assert.match(await show.text(), /Series not found/);
});

test('a show the catalog does not know answers the 404 page with v1 copy and title, matching the app page, in both modes', async () => {
  const fixture = await thrown(showMetadata(documentRequest('/title/tv/69658'), {id: '69658'}));
  assert.equal(fixture.status, 404);
  assert.equal(fixture.headers.get('x-robots-tag'), 'noindex');
  const html = await fixture.text();
  assert.match(html, new RegExp(`<title>Series — ${APP_NAME}</title>`));
  assert.match(html, /<h1>Series not found<\/h1>/);
  assert.match(html, /<p>This series is not listed in the catalog\. Browse other shows or try again\.<\/p>/);
  assert.match(html, /<a href="\/shows">Browse shows<\/a><a href="\/title\/tv\/69658">Try again<\/a>/);
  assert.doesNotMatch(html, /Not found ·|load this movie|We couldn/);
  assert.ok((await showMetadata(documentRequest('/title/tv/9100002'), {id: '9100002'})).title?.toString().startsWith('The Quiet Orchard (TV series)'));
  delete process.env.YIFY_API_FIXTURES;
  upstreams = stubUpstreams();
  const live = await thrown(showMetadata(documentRequest('/title/tv/9999999'), {id: '9999999'}));
  assert.equal(live.status, 404);
  assert.match(await live.text(), /Series not found/);
  assert.deepEqual(upstreams.paths('eztvx.to'), ['/api/get-torrents?page=1&limit=50&imdb_id=9999999']);
});

test('a show scan that fails is not a missing show: the document stays a 200 with the generic head', async () => {
  delete process.env.YIFY_API_FIXTURES;
  upstreams = stubUpstreams((_request, url) => (url.hostname === 'eztvx.to' ? new Response('down', {status: 502}) : null));
  const show = await showMetadata(documentRequest('/title/tv/910001'), {id: '910001'});
  assert.equal(show.title, `TV show | ${APP_NAME}`);
  assert.deepEqual(show.robots, {index: false, follow: false});
});

test('the canonical document loads the movie and its JSON-LD for the twin, with no release values', async () => {
  const movie = await movieLoader(documentRequest(CANONICAL), {id: '38698-the-matrix-resurrections'});
  assert.ok(!(movie instanceof Response));
  assert.equal(movie.title.key, 'movie:38698');
  assert.equal(movie.title.title, 'The Matrix Resurrections');
  assert.equal(JSON.parse(movie.jsonLd)['@type'], 'Movie');
  const serialized = JSON.stringify(movie);
  for (const forbidden of ['releases', 'seeds', 'peers', 'bluray', 'magnet', 'aggregateRating']) assert.ok(!serialized.includes(forbidden), forbidden);
});

test('route ids accept 1 to MAX_TITLE_ID with up to ten digits', () => {
  assert.deepEqual(parseIdParam({id: '38698-the-matrix-resurrections'}), {id: 38698, raw: '38698-the-matrix-resurrections'});
  assert.deepEqual(parseIdParam({id: '2147483647'}), {id: 2147483647, raw: '2147483647'});
  assert.equal(parseIdParam({id: '2147483648'}), null);
  assert.equal(parseIdParam({id: '0'}), null);
  assert.equal(parseIdParam({id: ['38698', 'x']}), null);
  assert.equal(parseIdParam({}), null);
});

test('an upstream outage on a document answers an uncached 503, while a catalog 404 becomes the 404 page', async () => {
  const request = documentRequest(CANONICAL);
  const outage = await thrown(loadForDocument(request, async () => {
    throw new UpstreamError('unavailable', 503, null);
  }));
  assert.equal(outage.status, 503);
  assert.equal(outage.headers.get('cache-control'), 'no-store');
  assert.equal(outage.headers.get('retry-after'), '30');
  assert.match(await outage.text(), /href="\/title\/movie\/38698-the-matrix-resurrections"/);
  assert.equal(await loadForDocument(request, async () => {
    throw new UpstreamError('not_found', 404, null);
  }), null);
  await assert.rejects(loadForDocument(request, async () => {
    throw new TypeError('bug');
  }), TypeError);
});

test('outside fixture mode the movie document comes from the YTS loader and the show head from the EZTV scan', async () => {
  delete process.env.YIFY_API_FIXTURES;
  upstreams = stubUpstreams();
  const movie = await movieLoader(documentRequest(CANONICAL), {id: '38698-the-matrix-resurrections'});
  assert.ok(!(movie instanceof Response));
  assert.equal(movie.title.slug, 'the-matrix-resurrections');
  assert.deepEqual(upstreams.paths('movies-api.accel.li').sort(), [
    '/api/v2/movie_details.json?movie_id=38698&with_images=true&with_cast=true',
    '/api/v2/movie_suggestions.json?movie_id=38698',
  ]);
  const missing = await thrown(movieLoader(documentRequest('/title/movie/999999'), {id: '999999'}));
  assert.equal(missing.status, 404);
  const show = await showMetadata(documentRequest('/title/tv/910001'), {id: '910001'});
  assert.equal(show.title, `Lantern Street (TV series) — where to watch | ${APP_NAME}`);
  assert.deepEqual(upstreams.paths('api.themoviedb.org'), []);
});

test('a catalog outage answers the 503 page for a movie, and a slow show scan leaves the show head generic after the deadline', async () => {
  delete process.env.YIFY_API_FIXTURES;
  clock = installFakeClock();
  upstreams = stubUpstreams((request, url) => {
    if (url.hostname === 'movies-api.accel.li') return new Response('{}', {status: 500});
    if (url.hostname === 'eztvx.to') return new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}));
    return null;
  });
  const outage = await thrown(movieLoader(documentRequest(CANONICAL), {id: '38698-the-matrix-resurrections'}));
  assert.equal(outage.status, 503);
  const pending = showMetadata(documentRequest('/title/tv/910001'), {id: '910001'});
  await clock.advance(SHOW_METADATA_MS);
  const show = await pending;
  assert.equal(show.title, `TV show | ${APP_NAME}`);
  assert.deepEqual(show.robots, {index: false, follow: false});
});
