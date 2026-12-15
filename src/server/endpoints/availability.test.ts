import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {post, readJson, tmdbFixtures, stubUpstreams} from '@/server/testing/upstreams';
import {availabilityRoute} from './availability';

interface Offer {
  id: number;
  name: string;
  logoPath: string | null;
  priority: number;
}

interface Availability {
  region: string;
  items: Record<string, {region: string; offers: Record<string, Offer[]>; link: string | null; attribution: string} | null>;
  failed: string[];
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
});

function availability(region: string, keys: string[], headers: Record<string, string> = {}): Promise<Response> {
  return availabilityRoute(post('/api/v2/availability', {region, keys}, headers), {});
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

test('availability maps recorded watch providers to offers for the region', async () => {
  const calls = upstream();
  const raw = await (await tmdbFixtures(new Request('https://api.themoviedb.org/3/movie/603/watch/providers?language=en-US&api_key=x'))).json() as {results: Record<string, Record<string, unknown>>};
  const response = await availability('IN', ['movie:299536', 'movie:603', 'tv:1399']);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.availability);
  const body = await readJson(response) as unknown as Availability;
  assert.equal(body.region, 'IN');
  assert.deepEqual(body.failed, []);
  assert.deepEqual(Object.keys(body.items).sort(), ['movie:299536', 'movie:603', 'tv:1399']);
  const matrix = body.items['movie:603'];
  assert.ok(matrix !== null);
  assert.equal(matrix.attribution, 'JustWatch');
  assert.equal(matrix.link, raw.results.IN.link);
  const flatrate = (raw.results.IN.flatrate as {provider_id: number}[]).map((provider) => provider.provider_id).sort();
  assert.deepEqual(matrix.offers.stream.map((offer) => offer.id).sort(), flatrate);
  assert.deepEqual(Object.keys(matrix.offers).sort(), ['ads', 'buy', 'free', 'rent', 'stream']);
  assert.deepEqual(matrix.offers.stream.map((offer) => offer.priority), [...matrix.offers.stream.map((offer) => offer.priority)].sort((a, b) => a - b));
  assert.deepEqual(calls.paths('api.themoviedb.org').sort(), ['/movie/299536/watch/providers?language=en-US', '/movie/603/watch/providers?language=en-US', '/tv/1399/watch/providers?language=en-US']);
  const us = await readJson(await availability('US', ['movie:603'])) as unknown as Availability;
  assert.equal(us.items['movie:603']?.region, 'US');
  assert.equal(calls.urls.length, 3);
});

test('a region without offers gets empty offers, an unknown title null, and a transient failure lands in failed', async () => {
  upstream((request, url) => url.pathname === '/3/tv/1399/watch/providers' ? json({}, 500) : null);
  const response = await availability('AQ', ['movie:603', 'movie:999999999', 'tv:1399']);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  const body = await readJson(response) as unknown as Availability;
  assert.deepEqual(body.items['movie:603']?.offers, {stream: [], free: [], ads: [], rent: [], buy: []});
  assert.equal(body.items['movie:999999999'], null);
  assert.equal('tv:1399' in body.items, false);
  assert.deepEqual(body.failed, ['tv:1399']);
});

test('keys still pending at the 12 s deadline are listed in failed', async () => {
  upstream((request, url) => url.pathname === '/3/movie/603/watch/providers' ? new Promise<Response>(() => undefined) : null);
  const pending = availability('IN', ['movie:299536', 'movie:603']);
  await clock.advance(12_000);
  const body = await readJson(await pending) as unknown as Availability;
  assert.deepEqual(body.failed, ['movie:603']);
  assert.ok(body.items['movie:299536']);
});

test('availability validates the body before admission and charges one token per ten keys', async () => {
  const calls = upstream((request, url) => url.pathname.endsWith('/watch/providers') ? json({id: 1, results: {}}) : null);
  const keys = Array.from({length: 40}, (_, index) => `movie:${index + 1}`).sort();
  for (let request = 0; request < 30; request += 1) {
    const response = await availability('IN', keys, {'X-Real-IP': '203.0.113.9'});
    assert.equal(response.status, 200, `request ${request}`);
  }
  const denied = await availability('IN', keys, {'X-Real-IP': '203.0.113.9'});
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.ok(Number(denied.headers.get('retry-after')) >= 1);
  const before = calls.urls.length;
  for (const body of [{region: 'IN', keys: []}, {region: 'IN', keys: ['movie:1', 'movie:1']}, {region: 'in', keys: ['movie:1']},
    {region: 'IN', keys: Array.from({length: 41}, (_, index) => `movie:${index + 1}`)}]) {
    const response = await availabilityRoute(post('/api/v2/availability', body, {'X-Real-IP': '203.0.113.10'}), {});
    assert.ok(response.status === 400 || response.status === 413, JSON.stringify(body).slice(0, 60));
  }
  assert.equal(calls.urls.length, before);
});
