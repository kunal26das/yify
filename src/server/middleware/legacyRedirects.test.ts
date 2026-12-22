import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {createAdmission} from '@/server/http/admission';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {APP_REDIRECTS, LEGACY_REDIRECT_PATTERNS, legacyRedirect, LOOKUP_BUDGET_MS} from './legacyRedirects';

const DEPLOYMENT = 'https://yify--p1x2y3z4.expo.app';
const CONFIG_REDIRECTS = JSON.parse(readFileSync(new URL('../../../config/legacy-redirects.json', import.meta.url), 'utf8')) as {source: string; destination: string}[];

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
  delete process.env.YIFY_LEGACY_CATALOG;
  delete process.env.YIFY_API_FIXTURES;
});

async function location(path: string, method = 'GET', headers: Record<string, string> = {}): Promise<string | null | undefined> {
  const response = await legacyRedirect(new Request(`${DEPLOYMENT}${path}`, {method, headers}));
  if (response === undefined) return undefined;
  assert.equal(response.status, 301, path);
  return response.headers.get('location');
}

test('/movies maps v1 browse parameters to the v2 search URL and /shows to TV search', async () => {
  const calls = upstream();
  assert.equal(await location('/movies?query=dune&genre=action&minimum_rating=7.3&sort_by=seeds&quality=1080p&order_by=asc&focus=1'),
    '/search?q=dune&type=movie&genres=28&rating_min=7');
  assert.equal(await location('/movies?genre=sci-fi&sort_by=year&minimum_rating=6.9'), '/search?type=movie&genres=878&sort=release&rating_min=6.5');
  assert.equal(await location('/movies?sort_by=title&query=the%20matrix'), '/search?q=the%20matrix&type=movie&sort=title');
  assert.equal(await location('/movies'), '/search?type=movie');
  assert.equal(await location('/movies', 'HEAD'), '/search?type=movie');
  assert.equal(await location('/shows'), '/search?type=tv');
  assert.equal(await location('/shows?page=3'), '/search?type=tv');
  assert.equal(calls.urls.length, 0);
});

test('/movie/{v1Id} redirects through the legacy lookup to the title path', async () => {
  const calls = upstream();
  assert.equal(await location('/movie/8462'), '/title/movie/299536-avengers-infinity-war');
  assert.equal(await location('/movie/8462', 'HEAD'), '/title/movie/299536-avengers-infinity-war');
  assert.deepEqual(calls.paths('movies-api.accel.li'), ['/api/v2/movie_details.json?movie_id=8462']);
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/find/tt4154756?external_source=imdb_id&language=en-US']);
});

test('/show/{imdbDigits} pads the digits and redirects through find', async () => {
  const calls = upstream();
  assert.equal(await location('/show/944947'), '/title/tv/1399-game-of-thrones');
  assert.equal(await location('/show/tt0944947'), '/title/tv/1399-game-of-thrones');
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/find/tt0944947?external_source=imdb_id&language=en-US']);
});

test('unknown, malformed and retired ids fall through to the page without a redirect', async () => {
  const calls = upstream();
  for (const path of ['/movie/404', '/movie/abc', '/movie/0', '/movie/3000000000', '/movie/8462/extra', '/show/0', '/show/abc', '/show/7654321']) {
    assert.equal(await location(path), undefined, path);
  }
  assert.deepEqual(calls.paths('movies-api.accel.li'), ['/api/v2/movie_details.json?movie_id=404']);
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/find/tt7654321?external_source=imdb_id&language=en-US']);
  process.env.YIFY_LEGACY_CATALOG = 'gone';
  const before = calls.urls.length;
  assert.equal(await location('/movie/8462'), undefined);
  assert.equal(calls.urls.length, before);
});

test('a lookup that outlives the 5 s budget or fails upstream falls through', async () => {
  let aborted = false;
  upstream((request, url) => {
    if (url.hostname === 'movies-api.accel.li' && url.searchParams.get('movie_id') === '8462') {
      return new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => {
        aborted = true;
        reject(request.signal.reason);
      }, {once: true}));
    }
    if (url.hostname === 'api.themoviedb.org') return new Response('{}', {status: 500});
    return null;
  });
  const pending = location('/movie/8462');
  await clock.advance(LOOKUP_BUDGET_MS - 1);
  let settled = false;
  void pending.then(() => {
    settled = true;
  });
  await clock.advance(0);
  assert.equal(settled, false);
  await clock.advance(1);
  assert.equal(await pending, undefined);
  assert.equal(aborted, true);
  assert.equal(await location('/show/944947'), undefined);
});

test('a client over its admission budget falls through without an upstream request', async () => {
  const calls = upstream();
  const admission = createAdmission();
  for (let spent = 0; spent < 120; spent += 15) {
    const permit = admission.acquire(new Request(DEPLOYMENT, {headers: {'X-Real-IP': '192.0.2.44'}}), 'json', 15);
    assert.equal(permit.allowed, true);
    if (permit.allowed) permit.release();
  }
  assert.equal(await location('/movie/8462', 'GET', {'X-Real-IP': '192.0.2.44'}), undefined);
  assert.equal(calls.urls.length, 0);
  assert.equal(await location('/movies', 'GET', {'X-Real-IP': '192.0.2.44'}), '/search?type=movie');
});

test('fixture mode resolves known legacy ids without any upstream request', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  assert.equal(await location('/movie/8462'), '/title/movie/299536-avengers-infinity-war');
  assert.equal(calls.urls.length, 0);
});

test('app redirects answer with relative, ungrouped locations that keep the query', async () => {
  upstream();
  const relative = CONFIG_REDIRECTS.filter((redirect) => redirect.destination.startsWith('/'));
  assert.deepEqual(Object.fromEntries(relative.map((redirect) => [redirect.source, redirect.destination])), APP_REDIRECTS);
  for (const [source, destination] of Object.entries(APP_REDIRECTS)) {
    assert.equal(await location(source), destination);
    assert.equal(await location(`${source}?tab=insights&source=website`), `${destination}?tab=insights&source=website`);
  }
  for (const redirect of CONFIG_REDIRECTS.filter((item) => !item.destination.startsWith('/'))) {
    assert.equal(await location(redirect.source), undefined, redirect.source);
  }
  const exact = ['/movies', '/shows', ...Object.keys(APP_REDIRECTS)];
  assert.deepEqual(LEGACY_REDIRECT_PATTERNS, [...exact.flatMap((path) => [path, `${path}/`]), '/movie/[id]', '/show/[imdbId]']);
});

test('the middleware leaves /guide and /guide/ to the static guide page', async () => {
  const calls = upstream();
  for (const path of ['/guide', '/guide/', '/guide?ref=support', '/guide.html']) assert.equal(await location(path), undefined, path);
  assert.equal(LEGACY_REDIRECT_PATTERNS.some((pattern) => pattern.startsWith('/guide')), false);
  assert.equal(CONFIG_REDIRECTS.find((redirect) => redirect.source === '/guide')?.destination, 'https://yify.expo.app/guide.html');
  assert.equal(calls.urls.length, 0);
});

test('a trailing slash reaches the same redirect instead of the grouped config redirect', async () => {
  const calls = upstream();
  for (const [source, destination] of Object.entries(APP_REDIRECTS)) {
    assert.equal(await location(`${source}/`), destination, `${source}/`);
    assert.equal(await location(`${source}/?x=1`), `${destination}?x=1`, `${source}/?x=1`);
  }
  assert.equal(await location('/watchlist/?x=1'), '/library?x=1');
  assert.equal(await location('/movies/?genre=action&sort_by=rating'), '/search?type=movie&genres=28&sort=rating');
  assert.equal(await location('/shows/'), '/search?type=tv');
  assert.equal(calls.urls.length, 0);
  assert.equal(await location('/movie/8462/'), '/title/movie/299536-avengers-infinity-war');
  assert.equal(await location('/show/944947/', 'HEAD'), '/title/tv/1399-game-of-thrones');
  assert.equal(await location('/movie/8462/extra'), undefined);
});

test('every redirect location is relative and never echoes the deployment host', async () => {
  upstream();
  const paths = ['/movies?query=x', '/shows', '/movie/8462', '/show/944947', '/movie/8462/', ...Object.keys(APP_REDIRECTS).flatMap((path) => [path, `${path}/`])];
  for (const path of paths) {
    const value = await location(path);
    assert.ok(value?.startsWith('/') && !value.startsWith('//'), path);
    assert.ok(!value.includes('expo.app'), path);
  }
});
