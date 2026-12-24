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
import {CATALOG_HOSTS, stubUpstreams} from '@/server/testing/upstreams';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const NOT_FOUND_POLICY = 'public, max-age=3600, s-maxage=86400';
const JSON_TYPE = 'application/json; charset=utf-8';

type Handler = (request: Request, params: Record<string, string>) => Promise<Response>;
type Family = 'catalog' | 'tmdb';

interface Expected {
  status: number;
  code: string;
  retryAfter: number;
}

type Outcome = Expected | 'not_found';

interface Mode {
  name: string;
  respond: Override;
  yts: Outcome;
  eztv: Outcome;
  tmdb: Outcome;
  home: Outcome;
}

interface ErrorBody {
  error: {code: string; message: string; retryAfterSeconds?: number};
}

const UNAVAILABLE: Expected = {status: 502, code: 'upstream_unavailable', retryAfter: 30};
const TIMEOUT: Expected = {status: 504, code: 'upstream_timeout', retryAfter: 10};

const YTS_ROUTES: ReadonlySet<RouteResponse> = new Set(['list', 'search', 'title', 'releases']);
const EZTV_ROUTES: ReadonlySet<RouteResponse> = new Set(['show', 'season', 'shows']);
const TMDB_ROUTES: ReadonlySet<RouteResponse> = new Set(['find', 'regions', 'providers']);
const FAN_OUT: ReadonlySet<RouteResponse> = new Set(['availability', 'findBatch', 'facts']);
const OTHER: ReadonlySet<RouteResponse> = new Set(['home', 'health', 'geo']);

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
}

const hang: Override = (request) => new Promise<Response>((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true}));

const MODES: readonly Mode[] = [
  {name: '429 with Retry-After 7', respond: () => json({status_code: 25}, 429, {'Retry-After': '7'}),
    yts: {status: 503, code: 'upstream_rate_limited', retryAfter: 10}, eztv: UNAVAILABLE, tmdb: {status: 503, code: 'upstream_rate_limited', retryAfter: 7},
    home: UNAVAILABLE},
  {name: '500', respond: () => json({status_message: 'Internal error.'}, 500), yts: UNAVAILABLE, eztv: UNAVAILABLE, tmdb: UNAVAILABLE, home: UNAVAILABLE},
  {name: '401', respond: () => json({success: false, status_code: 7}, 401), yts: UNAVAILABLE, eztv: UNAVAILABLE, tmdb: UNAVAILABLE, home: UNAVAILABLE},
  {name: 'invalid JSON', respond: () => new Response('<html>busy</html>', {status: 200, headers: {'Content-Type': 'application/json'}}),
    yts: UNAVAILABLE, eztv: UNAVAILABLE, tmdb: UNAVAILABLE, home: UNAVAILABLE},
  {name: 'hang', respond: hang, yts: TIMEOUT, eztv: TIMEOUT, tmdb: TIMEOUT, home: TIMEOUT},
  {name: '404', respond: () => json({success: false, status_code: 34}, 404), yts: 'not_found', eztv: UNAVAILABLE, tmdb: 'not_found', home: UNAVAILABLE},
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

function fail(family: Family, respond: Override): void {
  upstreams?.restore();
  upstreams = stubUpstreams((request, url) => (family === 'catalog' ? CATALOG_HOSTS.includes(url.hostname) : url.hostname === 'api.themoviedb.org') ? respond(request, url) : null);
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

function region(routeCase: RouteCase): string {
  return (routeCase.body as {region: string}).region;
}

function batchIds(routeCase: RouteCase): string[] {
  return new URL(routeCase.path, ORIGIN).searchParams.get('ids')?.split(',') ?? [];
}

async function assertOutcome(response: Response, expected: Outcome, label: string): Promise<void> {
  if (expected === 'not_found') {
    assert.equal(response.status, 404, label);
    assert.equal(response.headers.get('cache-control'), NOT_FOUND_POLICY, label);
    assert.equal(response.headers.get('retry-after'), null, label);
    const body = await response.json() as ErrorBody;
    assert.equal(body.error.code, 'not_found', label);
    assert.equal(body.error.retryAfterSeconds, undefined, label);
    return;
  }
  assert.equal(response.status, expected.status, label);
  assert.equal(response.headers.get('content-type'), JSON_TYPE, label);
  assert.equal(response.headers.get('cache-control'), 'no-store', label);
  assert.equal(response.headers.get('retry-after'), String(expected.retryAfter), label);
  assert.equal(response.headers.get('x-yify-source'), null, label);
  const body = await response.json() as ErrorBody;
  assert.equal(body.error.code, expected.code, label);
  assert.equal(body.error.retryAfterSeconds, expected.retryAfter, label);
}

async function assertHealthy(response: Response, label: string): Promise<void> {
  assert.equal(response.status, 200, label);
  assert.notEqual(response.headers.get('cache-control'), 'no-store', label);
  await response.arrayBuffer();
}

async function assertCatalogFailure(routeCase: RouteCase, mode: Mode, response: Response, label: string): Promise<void> {
  const kind = routeCase.response;
  if (YTS_ROUTES.has(kind)) return assertOutcome(response, mode.yts, label);
  if (EZTV_ROUTES.has(kind)) return assertOutcome(response, mode.eztv, label);
  if (TMDB_ROUTES.has(kind) || kind === 'findBatch' || kind === 'geo') return assertHealthy(response, label);
  if (kind === 'home') return assertOutcome(response, mode.home, label);
  if (kind === 'health') return assertOutcome(response, UNAVAILABLE, label);
  if (kind === 'facts') return assertFactsFailure(response, mode, batchIds(routeCase).map(Number), label);
  assert.equal(kind, 'availability', label);
  const missing = mode.yts === 'not_found';
  assert.equal(response.status, 200, label);
  const body = await response.json() as Record<string, any>;
  assert.equal(response.headers.get('cache-control'), missing ? CACHE_POLICIES.availability : CACHE_POLICIES.lastGood, label);
  assert.ok(body.items['tv:944947'], `${label}: the show needs no catalog request`);
  assert.equal(body.items['tv:944947'].region, region(routeCase), label);
  if (missing) {
    assert.equal(body.items['movie:38698'], null, label);
    assert.deepEqual(body.failed, [], label);
  } else {
    assert.equal('movie:38698' in body.items, false, label);
    assert.deepEqual(body.failed, ['movie:38698'], label);
  }
}

async function assertFactsFailure(response: Response, mode: Mode, ids: number[], label: string): Promise<void> {
  assert.equal(response.status, 200, label);
  const body = await response.json() as Record<string, any>;
  if (mode.yts === 'not_found') {
    assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail, label);
    assert.deepEqual(body, {v: 2, items: Object.fromEntries(ids.map((id) => [String(id), null])), failed: []}, label);
    return;
  }
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
  assert.deepEqual({...body, failed: [...body.failed].sort((a: number, b: number) => a - b)}, {v: 2, items: {}, failed: ids}, label);
}

async function assertTmdbFailure(routeCase: RouteCase, mode: Mode, response: Response, label: string): Promise<void> {
  const kind = routeCase.response;
  if (TMDB_ROUTES.has(kind)) return assertOutcome(response, mode.tmdb, label);
  if (!FAN_OUT.has(kind) || kind === 'facts') return assertHealthy(response, label);
  assert.equal(response.status, 200, label);
  const body = await response.json() as Record<string, any>;
  if (kind === 'findBatch') {
    const ids = batchIds(routeCase);
    if (mode.tmdb === 'not_found') {
      assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.mappingMiss, label);
      assert.deepEqual(body, {v: 2, items: Object.fromEntries(ids.map((imdbId) => [imdbId, null])), failed: []}, label);
      return;
    }
    assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
    assert.deepEqual({...body, failed: [...body.failed].sort()}, {v: 2, items: {}, failed: ids}, label);
    return;
  }
  if (mode.tmdb === 'not_found') {
    assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.availability, label);
    assert.deepEqual(body, {v: 2, region: region(routeCase), items: {'movie:38698': null, 'tv:944947': null}, failed: []}, label);
    return;
  }
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood, label);
  assert.deepEqual({...body, failed: [...body.failed].sort()}, {v: 2, region: region(routeCase), items: {}, failed: ['movie:38698', 'tv:944947']}, label);
}

for (const mode of MODES) {
  test(`YTS and EZTV ${mode.name}: catalog routes answer their envelope, fan-out routes settle and TMDB-only routes are unaffected`, async () => {
    for (const routeCase of ROUTE_CASES) {
      fail('catalog', mode.respond);
      await assertCatalogFailure(routeCase, mode, await call(routeCase), `${routeCase.name} with the catalog ${mode.name}`);
    }
  });

  test(`TMDB ${mode.name}: the artwork and where-to-watch routes answer their envelope and every catalog route is unaffected`, async () => {
    for (const routeCase of ROUTE_CASES) {
      fail('tmdb', mode.respond);
      await assertTmdbFailure(routeCase, mode, await call(routeCase), `${routeCase.name} with TMDB ${mode.name}`);
    }
  });
}

test('the failure tables cover every route of the route cases', () => {
  const covered = new Set(ROUTE_CASES.map((routeCase) => routeCase.response));
  assert.deepEqual([...covered].sort(), [...YTS_ROUTES, ...EZTV_ROUTES, ...TMDB_ROUTES, ...FAN_OUT, ...OTHER].sort());
});
