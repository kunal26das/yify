import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {apiLines, captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {releasesRoute} from './releases';
import {seasonRoute} from './season';
import {titleRoute} from './title';

const DETAILS = '/api/v2/movie_details.json?movie_id=38698&with_images=true&with_cast=true';
const SUGGESTIONS = '/api/v2/movie_suggestions.json?movie_id=38698';
const SHOW_SCAN = ['/api/get-torrents?page=1&limit=50&imdb_id=0910001', '/api/get-torrents?page=2&limit=50&imdb_id=0910001'];
const NOT_FOUND_CACHE = 'public, max-age=3600, s-maxage=86400';

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/v2/${name}`, import.meta.url), 'utf8'));
}

let clock: FakeClock;
let logs: LogCapture;
let upstreams: Upstreams | null = null;

function upstream(override?: Override): Upstreams {
  upstreams?.restore();
  upstreams = stubUpstreams(override);
  return upstreams;
}

beforeEach(() => {
  clock = installFakeClock();
  logs = captureLogs();
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  logs.restore();
  clock.restore();
  delete process.env.YIFY_API_FIXTURES;
});

function movie(id: string, query = ''): Promise<Response> {
  return titleRoute(get(`/api/v2/title/movie/${id}${query}`), {type: 'movie', id});
}

function show(id: string, query = ''): Promise<Response> {
  return titleRoute(get(`/api/v2/title/tv/${id}${query}`), {type: 'tv', id});
}

function season(id: string, number: string, type = 'tv'): Promise<Response> {
  return seasonRoute(get(`/api/v2/title/${type}/${id}/season/${number}`), {type, id, season: number});
}

function releases(id: string, type = 'movie'): Promise<Response> {
  return releasesRoute(get(`/api/v2/title/${type}/${id}/releases`), {type, id});
}

test('a movie is the YTS details and suggestions projected without release values, cached in memory', async () => {
  const calls = upstream();
  const response = await movie('38698');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
  const body = await readJson(response) as {v: number; title: Record<string, any>};
  assert.deepEqual(body, fixture('title.movie.38698.json'));
  assert.equal(body.title.key, 'movie:38698');
  assert.equal(body.title.slug, 'the-matrix-resurrections');
  assert.equal(body.title.imdbId, 'tt10838180');
  assert.equal(body.title.rating, 5.6);
  assert.equal(body.title.voteCount, null);
  assert.equal(body.title.trailer.key, 'nNpvWBuTfrc');
  assert.equal('releases' in body.title || 'torrents' in body.title || 'availability' in body.title || 'crew' in body.title, false);
  assert.doesNotMatch(JSON.stringify(body), /magnet:|"hash"|\.torrent/);
  assert.deepEqual(calls.paths('movies-api.accel.li').sort(), [DETAILS, SUGGESTIONS].sort());
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
  const again = await movie('38698');
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, 2);
});

test('the releases of a movie reuse the cached details and are listed only for movies', async () => {
  const calls = upstream();
  assert.equal((await movie('38698')).status, 200);
  const response = await releases('38698');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.deepEqual(await readJson(response), fixture('releases.movie.38698.json'));
  assert.equal(calls.urls.length, 2);
  const tv = await releases('910001', 'tv');
  assert.equal(tv.status, 404);
  assert.equal(tv.headers.get('cache-control'), NOT_FOUND_CACHE);
  const missing = await releases('999999');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), {error: {code: 'not_found', message: 'The title was not found.'}});
});

test('a show is one cached EZTV scan by IMDb number; its seasons, including Other releases, come from the same scan', async () => {
  const calls = upstream();
  const response = await show('910001');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.deepEqual(await readJson(response), fixture('title.tv.910001.json'));
  assert.deepEqual(calls.paths('eztvx.to'), SHOW_SCAN);
  for (const number of ['2', '1', '0']) {
    const answer = await season('910001', number);
    assert.equal(answer.status, 200, number);
    assert.equal(answer.headers.get('cache-control'), CACHE_POLICIES.detail);
    assert.deepEqual(await readJson(answer), fixture(`season.tv.910001.${number}.json`), number);
  }
  const empty = await season('910001', '3');
  assert.equal(empty.status, 404);
  assert.deepEqual(await empty.json(), {error: {code: 'not_found', message: 'The season was not found.'}});
  assert.deepEqual(calls.paths('eztvx.to'), SHOW_SCAN);
  assert.equal((await season('38698', '1', 'movie')).status, 404);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
});

test('a show whose later episode pages fail answers 200 with its header, releases unavailable and the short lastGood policy', async () => {
  const calls = upstream();
  const response = await show('9100002');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.deepEqual(await readJson(response), fixture('title.tv.9100002.json'));
  const partial = await season('9100002', '3');
  assert.equal(partial.status, 502);
  assert.equal(partial.headers.get('cache-control'), 'no-store');
  assert.equal(partial.headers.get('retry-after'), '30');
  assert.ok(calls.paths('eztvx.to').includes('/api/get-torrents?page=2&limit=50&imdb_id=9100002'));
  process.env.YIFY_API_FIXTURES = '1';
  const fixed = await show('9100002');
  assert.equal(fixed.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.deepEqual(await readJson(fixed), fixture('title.tv.9100002.json'));
});

test('Try again after a partial show asks with fresh=1: a partial answer to it is never stored, and full answers keep their policy', async () => {
  const calls = upstream();
  const canonical = await show('9100002');
  assert.equal(canonical.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const scans = calls.paths('eztvx.to').length;
  const retried = await show('9100002', '?fresh=1');
  assert.equal(retried.status, 200);
  assert.equal(retried.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await readJson(retried), fixture('title.tv.9100002.json'));
  assert.ok(calls.paths('eztvx.to').length > scans, 'the retry scans EZTV again');
  const full = await show('910001', '?fresh=1');
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.deepEqual(await readJson(full), fixture('title.tv.910001.json'));
  assert.equal((await show('910001')).headers.get('cache-control'), CACHE_POLICIES.detail);
  for (const response of [await show('910001', '?fresh=0'), await show('910001', '?fresh=true'), await show('910001', '?fresh=1&fresh=1'), await movie('38698', '?fresh=1')]) {
    assert.equal(response.status, 400);
    assert.equal((await response.json() as {error: {code: string}}).error.code, 'invalid_request');
  }
  process.env.YIFY_API_FIXTURES = '1';
  assert.equal((await show('9100002', '?fresh=1')).headers.get('cache-control'), 'private, no-store');
  assert.equal((await show('9100002')).headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.equal((await show('910001', '?fresh=1')).headers.get('cache-control'), CACHE_POLICIES.detail);
});

test('unknown movies and shows answer 404 with the not_found envelope and its cache policy', async () => {
  upstream();
  for (const response of [await movie('999999'), await show('9999999')]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), NOT_FOUND_CACHE);
    assert.equal(response.headers.get('retry-after'), null);
    assert.deepEqual(await response.json(), {error: {code: 'not_found', message: 'The title was not found.'}});
  }
});

test('catalog failures map to the error envelope with Retry-After and no-store per status', async () => {
  const cases: {respond: () => Response; status: number; code: string; retryAfter: string}[] = [
    {respond: () => new Response('{}', {status: 429, headers: {'Retry-After': '7'}}), status: 503, code: 'upstream_rate_limited', retryAfter: '10'},
    {respond: () => new Response('{}', {status: 500}), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
    {respond: () => new Response('not json', {status: 200}), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
    {respond: () => Response.json({status: 'error', status_message: 'Rejected'}), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
  ];
  for (const [index, item] of cases.entries()) {
    upstream(() => item.respond());
    const response = await movie(String(1000 + index));
    assert.equal(response.status, item.status, item.code);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('retry-after'), item.retryAfter);
    const body = await response.json() as {error: {code: string; retryAfterSeconds: number}};
    assert.equal(body.error.code, item.code);
    assert.equal(String(body.error.retryAfterSeconds), item.retryAfter);
  }
  assert.equal(logs.lines.some((line) => line.alert === 'tmdb_auth'), false);
});

test('a catalog that never answers times out as 504 with Retry-After 10', async () => {
  upstream((request) => new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true})));
  const pending = movie('38698');
  for (let step = 0; step < 13; step += 1) await clock.advance(1000);
  const response = await pending;
  assert.equal(response.status, 504);
  assert.equal(response.headers.get('retry-after'), '10');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json() as {error: {code: string}}).error.code, 'upstream_timeout');
});

test('after one success a failing catalog serves last-good with the lastGood policy; without one it answers 502', async () => {
  let failing = false;
  upstream(() => failing ? new Response('{}', {status: 500}) : null);
  assert.equal((await movie('38698')).status, 200);
  failing = true;
  await clock.advance(600_001);
  const stale = await movie('38698');
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('x-yify-source'), 'last-good');
  assert.equal(stale.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.equal((await readJson(stale) as {title: {key: string}}).title.key, 'movie:38698');
  const cold = await show('910001');
  assert.equal(cold.status, 502);
  assert.equal(cold.headers.get('retry-after'), '30');
  assert.equal(cold.headers.get('cache-control'), 'no-store');
  const lines = apiLines(logs);
  assert.equal(lines.at(-2)?.source, 'last-good');
  assert.equal(lines.at(-1)?.status, 502);
});

test('fixture mode answers titles, seasons and releases from the committed fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  const answer = await movie('38698');
  assert.equal(answer.headers.get('x-yify-source'), 'fixture');
  assert.deepEqual(await readJson(answer), fixture('title.movie.38698.json'));
  assert.deepEqual(await readJson(await releases('38698')), fixture('releases.movie.38698.json'));
  assert.deepEqual(await readJson(await show('910001')), fixture('title.tv.910001.json'));
  assert.deepEqual(await readJson(await show('9100001')), fixture('title.tv.9100001.json'));
  assert.deepEqual(await readJson(await season('910001', '0')), fixture('season.tv.910001.0.json'));
  assert.equal((await movie('1')).status, 404);
  assert.equal((await show('1')).status, 404);
  assert.equal((await season('910001', '9')).status, 404);
  assert.equal(calls.urls.length, 0);
});

test('invalid parameters answer 400 with the invalid_request envelope and its cache policy', async () => {
  const calls = upstream();
  for (const response of [
    await titleRoute(get('/api/v2/title/movie/abc'), {type: 'movie', id: 'abc'}),
    await titleRoute(get('/api/v2/title/film/38698'), {type: 'film', id: '38698'}),
    await titleRoute(get('/api/v2/title/person/6384'), {type: 'person', id: '6384'}),
    await titleRoute(get('/api/v2/title/movie/2147483648'), {type: 'movie', id: '2147483648'}),
    await titleRoute(get('/api/v2/title/movie/0'), {type: 'movie', id: '0'}),
    await movie('38698', '?region=IN'),
    await movie('38698', '?extra=1'),
    await season('910001', 'x'),
  ]) {
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=3600');
    assert.equal((await response.json() as {error: {code: string}}).error.code, 'invalid_request');
  }
  assert.equal(calls.urls.length, 0);
});
