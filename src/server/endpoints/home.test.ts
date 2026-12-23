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
import {homeRoute} from './home';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/v2/home.json', import.meta.url), 'utf8')) as Home;
const RAIL_ORDER = ['just-added', 'latest-episodes', 'top-10', 'uhd', 'top-rated', 'loved'];

interface Home {
  v: number;
  generatedAt: string;
  hero: {id: number; key: string}[];
  rails: {id: string; kind: string; items: unknown[]}[];
}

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

function home(query = ''): Promise<Response> {
  return homeRoute(get(`/api/v2/home${query}`), {});
}

test('home assembles the hero and the YTS and EZTV shelves in the v1 order from the recorded responses, looks each show up on TMDB, then serves memory', async () => {
  const calls = upstream();
  const response = await home();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.list);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  const body = await readJson(response) as unknown as Home;
  assert.equal(body.v, 2);
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER);
  assert.deepEqual(body.rails.map((rail) => rail.kind), ['landscape', 'shows', 'ranked', 'posters', 'posters', 'posters']);
  assert.deepEqual({...body, generatedAt: FIXTURE.generatedAt}, FIXTURE);
  assert.deepEqual([...new Set(calls.hosts())].sort(), ['api.themoviedb.org', 'eztvx.to', 'movies-api.accel.li']);
  assert.deepEqual(calls.paths('api.themoviedb.org').sort(), (body.rails.find((rail) => rail.id === 'latest-episodes')?.items as {imdbId: string}[])
    .map((show) => `/find/${show.imdbId}?external_source=imdb_id&language=en-US`).sort());
  assert.ok(Buffer.byteLength(JSON.stringify(body)) < 150 * 1024);
  const count = calls.urls.length;
  const again = await home();
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, count);
});

test('fixture mode answers with the committed home and makes no upstream request', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  const response = await home();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-yify-source'), 'fixture');
  assert.deepEqual(await readJson(response), FIXTURE);
  assert.equal(calls.urls.length, 0);
});

test('home takes no parameters, so the old region query is refused', async () => {
  const calls = upstream();
  const response = await home('?region=US');
  assert.equal(response.status, 400);
  assert.equal(((await readJson(response)).error as {code: string}).code, 'invalid_request');
  assert.equal(calls.urls.length, 0);
});

test('when the hero and four shelves fail the home answers 502, and a single failed shelf is only left out', async () => {
  upstream((request, url) => (url.hostname === 'movies-api.accel.li' ? new Response('{}', {status: 500}) : null));
  const failed = await home();
  assert.equal(failed.status, 502);
  assert.equal(((await readJson(failed)).error as {code: string}).code, 'upstream_unavailable');
  assert.deepEqual(apiLines(logs).map((line) => [line.route, line.status]), [['home', 502]]);
  upstreams?.restore();
  upstream((request, url) => (url.hostname === 'eztvx.to' ? new Response('{}', {status: 500}) : null));
  const partial = await home();
  assert.equal(partial.status, 200);
  const body = await readJson(partial) as unknown as Home;
  assert.deepEqual(body.rails.map((rail) => rail.id), RAIL_ORDER.filter((id) => id !== 'latest-episodes'));
});

test('a slow shelf is left out with the short cache, and a home with nothing loaded at the cutoff answers 504 instead of an empty page', async () => {
  const hang = (request: Request) => new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}));
  upstream((request, url) => (url.hostname === 'eztvx.to' ? hang(request) : null));
  const pending = home();
  for (let second = 0; second < 13; second += 1) await clock.advance(1000);
  const partial = await pending;
  assert.equal(partial.status, 200);
  assert.equal(partial.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.deepEqual((await readJson(partial) as unknown as Home).rails.map((rail) => rail.id), RAIL_ORDER.filter((id) => id !== 'latest-episodes'));
  upstreams?.restore();
  upstream((request) => hang(request));
  const stalled = home();
  for (let second = 0; second < 13; second += 1) await clock.advance(1000);
  const empty = await stalled;
  assert.equal(empty.status, 504);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.equal(empty.headers.get('retry-after'), '10');
  assert.equal(((await readJson(empty)).error as {code: string}).code, 'upstream_timeout');
});
