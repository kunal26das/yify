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
  delete process.env.YIFY_API_FIXTURES;
});

async function location(path: string, method = 'GET', headers: Record<string, string> = {}): Promise<string | null | undefined> {
  const response = await legacyRedirect(new Request(`${DEPLOYMENT}${path}`, {method, headers}));
  if (response === undefined) return undefined;
  assert.equal(response.status, 301, path);
  return response.headers.get('location');
}

const MATRIX_DETAILS = '/api/v2/movie_details.json?movie_id=38698&with_images=true&with_cast=true';

test('/movies maps each v1 browse parameter to its v2 search parameter, and /shows is the Shows page again', async () => {
  const calls = upstream();
  assert.equal(await location('/movies?genre=action&quality=2160p&minimum_rating=7&sort_by=like_count&order_by=asc'),
    '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc');
  assert.equal(await location('/movies?query=dune&genre=action&minimum_rating=7.3&sort_by=seeds&quality=1080p&order_by=asc&focus=1'),
    '/search?q=dune&genre=action&quality=1080p&rating=7&sort=seeds&order=asc');
  assert.equal(await location('/movies?genre=Sci-Fi&sort_by=year'), '/search?genre=sci-fi&sort=year');
  assert.equal(await location('/movies?sort_by=title&query=the%20matrix'), '/search?q=the%20matrix&sort=title');
  assert.equal(await location('/movies?query=tt10838180'), '/search?q=tt10838180');
  assert.equal(await location('/movies?genre=anime&quality=4k&minimum_rating=0&sort_by=popularity&order_by=up&focus=1'), '/search');
  assert.equal(await location('/movies'), '/search');
  assert.equal(await location('/movies', 'HEAD'), '/search');
  assert.equal(await location('/shows'), undefined);
  assert.equal(await location('/shows?page=3'), undefined);
  assert.equal(await location('/shows/'), undefined);
  assert.equal(LEGACY_REDIRECT_PATTERNS.some((pattern) => pattern.startsWith('/shows')), false);
  assert.equal(calls.urls.length, 0);
});

test('/movie/{id} redirects to the slugged title path from the cached YTS details', async () => {
  const calls = upstream();
  assert.equal(await location('/movie/38698'), '/title/movie/38698-the-matrix-resurrections');
  assert.equal(await location('/movie/38698', 'HEAD'), '/title/movie/38698-the-matrix-resurrections');
  assert.deepEqual(calls.paths('movies-api.accel.li'), [MATRIX_DETAILS]);
  assert.deepEqual(calls.paths('api.themoviedb.org'), []);
});

test('/show/{imdbDigits} redirects to the show number without any lookup', async () => {
  const calls = upstream();
  assert.equal(await location('/show/0069658'), '/title/tv/69658');
  assert.equal(await location('/show/944947'), '/title/tv/944947');
  assert.equal(await location('/show/tt0944947'), '/title/tv/944947');
  assert.equal(await location('/show/7654321', 'HEAD'), '/title/tv/7654321');
  assert.equal(calls.urls.length, 0);
});

test('a movie YTS does not know still redirects to the bare title path; malformed ids fall through to the page', async () => {
  const calls = upstream();
  assert.equal(await location('/movie/999999'), '/title/movie/999999');
  for (const path of ['/movie/abc', '/movie/0', '/movie/3000000000', '/movie/8462/extra', '/show/0', '/show/abc', '/show/12345678901']) {
    assert.equal(await location(path), undefined, path);
  }
  assert.deepEqual(calls.paths('movies-api.accel.li'), ['/api/v2/movie_details.json?movie_id=999999&with_images=true&with_cast=true']);
});

test('a lookup that outlives the 5 s budget or fails upstream redirects to the bare title path', async () => {
  let aborted = false;
  upstream((request, url) => {
    if (url.hostname === 'movies-api.accel.li' && url.searchParams.get('movie_id') === '8462') {
      return new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => {
        aborted = true;
        reject(request.signal.reason);
      }, {once: true}));
    }
    if (url.hostname === 'movies-api.accel.li') return new Response('{}', {status: 500});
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
  assert.equal(await pending, '/title/movie/8462');
  assert.equal(aborted, true);
  assert.equal(await location('/movie/38698'), '/title/movie/38698');
});

test('a client over its admission budget gets the bare title path without an upstream request', async () => {
  const calls = upstream();
  const admission = createAdmission();
  for (let spent = 0; spent < 120; spent += 15) {
    const permit = admission.acquire(new Request(DEPLOYMENT, {headers: {'X-Real-IP': '192.0.2.44'}}), 'json', 15);
    assert.equal(permit.allowed, true);
    if (permit.allowed) permit.release();
  }
  assert.equal(await location('/movie/38698', 'GET', {'X-Real-IP': '192.0.2.44'}), '/title/movie/38698');
  assert.equal(calls.urls.length, 0);
  assert.equal(await location('/movies', 'GET', {'X-Real-IP': '192.0.2.44'}), '/search');
});

test('fixture mode resolves the fixture movie without any upstream request', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  assert.equal(await location('/movie/38698'), '/title/movie/38698-the-matrix-resurrections');
  assert.equal(await location('/movie/8462'), '/title/movie/8462');
  assert.equal(await location('/show/0069658'), '/title/tv/69658');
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
  const exact = ['/movies', ...Object.keys(APP_REDIRECTS)];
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
  assert.equal(await location('/movies/?genre=action&sort_by=rating'), '/search?genre=action&sort=rating');
  assert.equal(await location('/show/944947/', 'HEAD'), '/title/tv/944947');
  assert.equal(calls.urls.length, 0);
  assert.equal(await location('/movie/38698/'), '/title/movie/38698-the-matrix-resurrections');
  assert.equal(await location('/movie/8462/extra'), undefined);
});

test('every redirect location is relative and never echoes the deployment host', async () => {
  upstream();
  const paths = ['/movies?query=x', '/movie/38698', '/movie/999999', '/show/944947', '/movie/38698/', ...Object.keys(APP_REDIRECTS).flatMap((path) => [path, `${path}/`])];
  for (const path of paths) {
    const value = await location(path);
    assert.ok(value?.startsWith('/') && !value.startsWith('//'), path);
    assert.ok(!value.includes('expo.app'), path);
  }
});
