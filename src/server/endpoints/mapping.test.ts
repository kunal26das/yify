import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {findRoute} from './find';

const YTS_HOST = 'movies-api.accel.li';
const FIND = JSON.parse(readFileSync(new URL('../fixtures/v2/find.json', import.meta.url), 'utf8')) as Record<string, unknown>;

let clock: FakeClock;
let logs: LogCapture;
let upstreams: Upstreams | null = null;

function upstream(override?: Override): Upstreams {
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

function find(imdbId: string): Promise<Response> {
  return findRoute(get(`/api/v2/find/${imdbId}`), {imdbId});
}

test('find returns the TMDB artwork for a movie or a show and 404s when TMDB has neither', async () => {
  const calls = upstream((request, url) => url.pathname === '/3/find/tt7654321' ? json({movie_results: [], tv_results: [], person_results: []}) : null);
  const matrix = await find('tt0133093');
  assert.equal(matrix.status, 200);
  assert.equal(matrix.headers.get('cache-control'), CACHE_POLICIES.mapping);
  assert.deepEqual(await readJson(matrix), FIND.tt0133093);
  const thrones = await readJson(await find('tt0944947')) as {artwork: {type: string; title: string}};
  assert.deepEqual([thrones.artwork.type, thrones.artwork.title], ['tv', 'Game of Thrones']);
  for (const response of [await find('tt7654321'), await find('tt1234567')]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  }
  assert.equal((await find('nm0000206')).status, 400);
  assert.deepEqual(calls.paths('api.themoviedb.org'), [
    '/find/tt0133093?external_source=imdb_id&language=en-US',
    '/find/tt0944947?external_source=imdb_id&language=en-US',
    '/find/tt7654321?external_source=imdb_id&language=en-US',
    '/find/tt1234567?external_source=imdb_id&language=en-US',
  ]);
  assert.equal(calls.paths(YTS_HOST).length, 0);
});

test('fixture mode answers find from the committed fixtures without the network', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  assert.deepEqual(await readJson(await find('tt0133093')), FIND.tt0133093);
  assert.equal((await find('tt7654321')).status, 404);
  assert.equal(calls.urls.length, 0);
});
