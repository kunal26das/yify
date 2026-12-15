import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, stubUpstreams} from '@/server/testing/upstreams';
import {healthRoute} from './health';
import {imageRoute} from './image';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

function health(): Promise<Response> {
  return healthRoute(get('/api/v2/health'), {});
}

function image(size: string, file: string, headers: Record<string, string> = {}): Promise<Response> {
  return imageRoute(get(`/api/v2/img/${size}/${file}`, headers), {size, file});
}

function bytes(body: Uint8Array<ArrayBuffer>, type: string, status = 200): Response {
  return new Response(body, {status, headers: {'Content-Type': type}});
}

test('health probes TMDB and the legacy catalog at most once a minute and never caches the answer', async () => {
  let tmdbDown = false;
  const calls = upstream((request, url) => tmdbDown && url.hostname === 'api.themoviedb.org' ? new Response('{}', {status: 500}) : null);
  const response = await health();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  assert.deepEqual(await readJson(response), {v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'env'});
  assert.deepEqual(calls.paths().sort(), ['/api/v2/list_movies.json?limit=1', '/configuration?language=en-US']);
  const cached = await health();
  assert.equal(cached.headers.get('x-yify-source'), 'memory');
  assert.equal(calls.urls.length, 2);
  tmdbDown = true;
  await clock.advance(60_000);
  const down = await health();
  assert.equal(down.status, 502);
  assert.equal(down.headers.get('retry-after'), '30');
  assert.equal(down.headers.get('cache-control'), 'no-store');
  assert.equal((await down.json() as {error: {code: string}}).error.code, 'upstream_unavailable');
});

test('a legacy outage fails health until the sunset retires the legacy probe', async () => {
  const calls = upstream((request, url) => url.hostname === 'movies-api.accel.li' ? new Response('{}', {status: 503}) : null);
  assert.equal((await health()).status, 502);
  await clock.advance(60_000);
  process.env.YIFY_LEGACY_CATALOG = 'gone';
  const before = calls.paths('movies-api.accel.li').length;
  const retired = await health();
  assert.equal(retired.status, 200);
  assert.deepEqual(await readJson(retired), {v: 2, ok: true, upstream: 'ok', legacy: 'retired', tmdbKey: 'env'});
  assert.equal(calls.paths('movies-api.accel.li').length, before);
});

test('without a TMDB key health fails fast with a tmdb_auth alert and no TMDB request', async () => {
  const calls = upstream();
  delete process.env.TMDB_API_KEY;
  const response = await health();
  assert.equal(response.status, 502);
  assert.equal(calls.paths('api.themoviedb.org').length, 0);
  assert.ok(logs.lines.some((line) => line.t === 'api' && line.alert === 'tmdb_auth'));
});

test('fixture mode answers health without any upstream request', async () => {
  const calls = upstream();
  process.env.YIFY_API_FIXTURES = '1';
  assert.deepEqual(await readJson(await health()), {v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'fixtures'});
  assert.equal((await image('w342', 'abcdef.jpg')).status, 404);
  assert.equal(calls.urls.length, 0);
});

test('the image proxy relays JPEG and PNG bytes from image.tmdb.org with the immutable policy', async () => {
  const calls = upstream((request, url) => {
    if (url.hostname !== 'image.tmdb.org') return null;
    if (url.pathname.endsWith('.png')) return bytes(PNG, 'image/png');
    return bytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg; charset=binary');
  });
  const jpeg = await image('w342', 'f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg');
  assert.equal(jpeg.status, 200);
  assert.equal(jpeg.headers.get('content-type'), 'image/jpeg');
  assert.equal(jpeg.headers.get('content-length'), '4');
  assert.equal(jpeg.headers.get('cache-control'), 'public, max-age=31536000, s-maxage=31536000, immutable');
  assert.equal(jpeg.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(jpeg.headers.get('access-control-allow-origin'), null);
  assert.deepEqual([...new Uint8Array(await jpeg.arrayBuffer())], [0xff, 0xd8, 0xff, 0xd9]);
  const png = await image('w92', 'pbpMk2JmcoNnQwx5JGpXngfoWtp.png');
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.deepEqual(calls.urls, ['https://image.tmdb.org/t/p/w342/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.png']);
});

test('the image proxy rejects other content types, oversized bodies and unknown files', async () => {
  const big = new Uint8Array(5_000_001);
  upstream((request, url) => {
    if (url.pathname.includes('html')) return bytes(Uint8Array.from([60, 104, 62]), 'text/html');
    if (url.pathname.includes('webp')) return bytes(PNG, 'image/webp');
    if (url.pathname.includes('declared')) return new Response(PNG, {headers: {'Content-Type': 'image/jpeg', 'Content-Length': '9000000'}});
    if (url.pathname.includes('streamed')) return bytes(big, 'image/jpeg');
    return new Response('{}', {status: 404});
  });
  for (const file of ['htmlpage.jpg', 'webpfile.png', 'declared.jpg', 'streamed.jpg']) {
    const response = await image('w500', file);
    assert.equal(response.status, 502, file);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const missing = await image('w500', 'missing.jpg');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
});

test('the image proxy validates size and file before any upstream request and uses the image admission pool', async () => {
  const calls = upstream((request, url) => url.hostname === 'image.tmdb.org' ? bytes(PNG, 'image/png') : null);
  for (const [size, file] of [['original', 'abcdef.jpg'], ['w342', 'logo.svg'], ['w342', 'ab.jpg'], ['w342', 'abc%2F..%2Fdef.jpg'], ['w342', 'abcdef.gif']]) {
    assert.equal((await image(size, file)).status, 400, `${size}/${file}`);
  }
  assert.equal(calls.urls.length, 0);
  for (let index = 0; index < 125; index += 1) {
    assert.equal((await image('w185', 'abcdefgh.png', {'X-Real-IP': '198.51.100.7'})).status, 200, String(index));
  }
});
