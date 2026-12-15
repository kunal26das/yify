import assert from 'node:assert/strict';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {RouteCase, RouteResponse} from '@/server/testing/routeCases';
import {caseRequest, ROUTE_CASES} from '@/server/testing/routeCases';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const NOT_FOUND_POLICY = 'public, max-age=3600, s-maxage=86400';
const JSON_TYPE = 'application/json; charset=utf-8';

type Handler = (request: Request, params: Record<string, string>) => Promise<Response>;

interface Expected {
  status: number;
  code: string;
  retryAfter: number;
}

interface Mode extends Expected {
  name: string;
  tmdb: Override;
}

interface ErrorBody {
  error: {code: string; message: string; retryAfterSeconds?: number};
}

const ENVELOPE: ReadonlySet<RouteResponse> = new Set(['discover', 'search', 'title', 'season', 'person', 'genres', 'regions', 'providers', 'find', 'legacy-movie']);
const COMPOSITE: ReadonlySet<RouteResponse> = new Set(['home', 'health']);
const COMPOSITE_FAILURE: Expected = {status: 502, code: 'upstream_unavailable', retryAfter: 30};
const TMDB_CASES = ROUTE_CASES.filter((routeCase) => routeCase.response !== 'geo');

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
}

const MODES: readonly Mode[] = [
  {name: '429 with Retry-After 7', status: 503, code: 'upstream_rate_limited', retryAfter: 7,
    tmdb: () => json({status_code: 25, status_message: 'Your request count is over the allowed limit.'}, 429, {'Retry-After': '7'})},
  {name: '500', status: 502, code: 'upstream_unavailable', retryAfter: 30, tmdb: () => json({status_code: 11, status_message: 'Internal error.'}, 500)},
  {name: '401', status: 502, code: 'upstream_unavailable', retryAfter: 30, tmdb: () => json({success: false, status_code: 7}, 401)},
  {name: 'invalid JSON', status: 502, code: 'upstream_unavailable', retryAfter: 30,
    tmdb: () => new Response('<html>busy</html>', {status: 200, headers: {'Content-Type': 'application/json'}})},
  {name: 'hang', status: 504, code: 'upstream_timeout', retryAfter: 10,
    tmdb: (request) => new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}))},
];

let clock: FakeClock;
let logs: LogCapture;
let upstreams: Upstreams | null = null;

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

function failTmdb(tmdb: Override): void {
  upstreams?.restore();
  upstreams = stubUpstreams((request, url) => url.hostname === 'api.themoviedb.org' ? tmdb(request, url) : null);
}

async function call(routeCase: RouteCase): Promise<Response> {
  const module = await import(pathToFileURL(join(ROOT, 'app/api/v2', routeCase.adapter)).href) as Record<string, Handler>;
  const pending = module[routeCase.method](caseRequest(ORIGIN, routeCase), {...routeCase.params});
  let settled = false;
  pending.then(() => {
    settled = true;
  }, () => {
    settled = true;
  });
  for (let second = 0; second < 30 && !settled; second += 1) await clock.advance(1000);
  return await pending;
}

function availabilityKeys(routeCase: RouteCase): string[] {
  return (routeCase.body as {keys: string[]}).keys;
}

function resolveIds(routeCase: RouteCase): {imdb: string[]; v1: number[]} {
  const body = routeCase.body as {imdb: string[]; v1: {id: number}[]};
  return {imdb: body.imdb, v1: body.v1.map((candidate) => candidate.id)};
}

async function assertEnvelope(response: Response, expected: Expected, label: string): Promise<void> {
  assert.equal(response.status, expected.status, label);
  assert.equal(response.headers.get('content-type'), JSON_TYPE, label);
  assert.equal(response.headers.get('cache-control'), 'no-store', label);
  assert.equal(response.headers.get('retry-after'), String(expected.retryAfter), label);
  assert.equal(response.headers.get('x-yify-source'), null, label);
  const body = await response.json() as ErrorBody;
  assert.equal(body.error.code, expected.code, label);
  assert.equal(body.error.retryAfterSeconds, expected.retryAfter, label);
}

for (const mode of MODES) {
  test(`TMDB ${mode.name}: every TMDB-backed route answers its envelope, Retry-After and Cache-Control`, async () => {
    for (const routeCase of TMDB_CASES) {
      failTmdb(mode.tmdb);
      const label = `${routeCase.name} with TMDB ${mode.name}`;
      const response = await call(routeCase);
      if (routeCase.response === 'availability') {
        assert.equal(response.status, 200, label);
        assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
        const body = await response.json() as {items: Record<string, unknown>; failed: string[]};
        assert.deepEqual(body, {v: 2, region: (routeCase.body as {region: string}).region, items: {}, failed: availabilityKeys(routeCase)}, label);
      } else if (routeCase.response === 'resolve') {
        assert.equal(response.status, 200, label);
        assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
        assert.deepEqual(await response.json(), {v: 2, imdb: {}, v1: {}, failed: resolveIds(routeCase)}, label);
      } else {
        assert.ok(ENVELOPE.has(routeCase.response) || COMPOSITE.has(routeCase.response), label);
        await assertEnvelope(response, COMPOSITE.has(routeCase.response) ? COMPOSITE_FAILURE : mode, label);
      }
    }
    assert.equal(upstreams?.hosts().every((host) => host === 'api.themoviedb.org' || host === 'movies-api.accel.li'), true);
  });
}

test('TMDB 404: lookups and lists answer not_found with its cache policy, composites 502, fan-out routes settle', async () => {
  const notFound: Override = () => json({success: false, status_code: 34, status_message: 'The resource you requested could not be found.'}, 404);
  for (const routeCase of TMDB_CASES) {
    failTmdb(notFound);
    const label = `${routeCase.name} with TMDB 404`;
    const response = await call(routeCase);
    if (ENVELOPE.has(routeCase.response)) {
      assert.equal(response.status, 404, label);
      assert.equal(response.headers.get('cache-control'), NOT_FOUND_POLICY, label);
      assert.equal(response.headers.get('retry-after'), null, label);
      const body = await response.json() as ErrorBody;
      assert.equal(body.error.code, 'not_found', label);
      assert.equal(body.error.retryAfterSeconds, undefined, label);
    } else if (COMPOSITE.has(routeCase.response)) {
      await assertEnvelope(response, COMPOSITE_FAILURE, label);
    } else if (routeCase.response === 'availability') {
      assert.equal(response.status, 200, label);
      assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.availability, label);
      const keys = availabilityKeys(routeCase);
      assert.deepEqual(await response.json(), {v: 2, region: (routeCase.body as {region: string}).region,
        items: Object.fromEntries(keys.map((key) => [key, null])), failed: []}, label);
    } else {
      assert.equal(routeCase.response, 'resolve', label);
      assert.equal(response.status, 200, label);
      assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
      const ids = resolveIds(routeCase);
      assert.deepEqual(await response.json(), {v: 2, imdb: Object.fromEntries(ids.imdb.map((id) => [id, null])), v1: {}, failed: {imdb: [], v1: ids.v1}}, label);
    }
  }
});

test('the failure table covers every TMDB-backed route of the route cases', () => {
  const covered = new Set(TMDB_CASES.map((routeCase) => routeCase.response));
  assert.deepEqual([...covered].sort(), [...ENVELOPE, ...COMPOSITE, 'availability', 'resolve'].sort());
});
