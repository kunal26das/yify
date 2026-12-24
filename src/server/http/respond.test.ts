import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {UpstreamError} from '@/server/tmdb/client';
import {AccessError} from './access';
import {invalidRequest, notFound} from './params';
import {KB, methodNotAllowed, preflight, publicHost, withApi, withBytes} from './respond';
import {recordUpstream} from './upstream';

const originalLog = console.log;
let lines: Record<string, unknown>[] = [];
let stub: FetchStub | null = null;

beforeEach(() => {
  resetServerState();
  lines = [];
  console.log = (line: string) => {
    lines.push(JSON.parse(line));
  };
});

afterEach(() => {
  console.log = originalLog;
  stub?.restore();
  stub = null;
});

function request(path = '/api/v2/home', headers: Record<string, string> = {}): Request {
  return new Request(`https://yify--abc.expo.app${path}`, {headers});
}

test('a result becomes JSON with the cache policy, the source header and one log line', async () => {
  const route = withApi('home', {deadlineMs: 1000, maxBytes: KB}, async ({budget, publicHost: host, params}) => {
    assert.equal(budget.remaining, 40);
    return {body: {v: 2, host, region: params.region}, policy: 'list', source: 'fixture'};
  });
  const response = await route(request('/api/v2/home', {'x-forwarded-host': 'yify.expo.app', 'eas-colo': 'bom'}), {region: 'IN'});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600, stale-if-error=604800');
  assert.equal(response.headers.get('x-yify-source'), 'fixture');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-expose-headers'), 'Retry-After');
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
  assert.deepEqual(await response.json(), {v: 2, host: 'yify.expo.app', region: 'IN'});
  assert.equal(lines.length, 1);
  assert.deepEqual({...lines[0], ms: 0}, {t: 'api', route: 'home', status: 200, ms: 0, source: 'fixture', colo: 'bom', upstream: []});
});

test('the log line lists the upstream calls, and a last-good result switches to the lastGood policy', async () => {
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async ({budget}) => {
    recordUpstream(budget, {host: 'tmdb', status: 503, ms: 12});
    return {body: {v: 2}, policy: 'detail', source: 'last-good'};
  });
  const response = await route(request('/api/v2/title/movie/603', {'eas-colo': 'sin'}), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-yify-source'), 'last-good');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=60');
  assert.deepEqual({...lines[0], ms: 0}, {t: 'api', route: 'title', status: 200, ms: 0, source: 'last-good', colo: 'sin',
    upstream: [{host: 'tmdb', status: 503, ms: 12}]});
  const health = await withApi('health', {deadlineMs: 1000, maxBytes: KB}, async () => ({body: {v: 2}, policy: 'private', source: 'last-good'}))(request(), {});
  assert.equal(health.headers.get('cache-control'), 'private, no-store');
});

test('a failure logs the error code it answers with, so a refused subscriber check and a rate-limited feed differ', async () => {
  const options = {deadlineMs: 1000, maxBytes: KB, visibility: 'private' as const};
  const unverified = withApi('anime', options, async () => {
    throw new AccessError(503);
  });
  const limited = withApi('anime', options, async ({budget}) => {
    recordUpstream(budget, {host: 'anime', status: 429, ms: 7});
    throw new UpstreamError('rate_limited', 429, 45);
  });
  const invalid = withApi('anime', options, async () => {
    throw invalidRequest('category must be english, non-english, raw or music-video.');
  });
  const headers = {'eas-colo': 'bom'};
  assert.equal((await unverified(request('/api/v2/anime', headers), {})).status, 503);
  assert.equal((await limited(request('/api/v2/anime', headers), {})).status, 503);
  assert.equal((await invalid(request('/api/v2/anime?category=all', headers), {})).status, 400);
  assert.deepEqual(lines.map((line) => ({...line, ms: 0})), [
    {t: 'api', route: 'anime', status: 503, code: 'verification_unavailable', ms: 0, source: null, colo: 'bom', upstream: []},
    {t: 'api', route: 'anime', status: 503, code: 'upstream_rate_limited', ms: 0, source: null, colo: 'bom', upstream: [{host: 'anime', status: 429, ms: 7}]},
    {t: 'api', route: 'anime', status: 400, code: 'invalid_request', ms: 0, source: null, colo: 'bom', upstream: []},
  ]);
});

function bytesStream(...chunks: number[][]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(Uint8Array.from(chunk));
      controller.close();
    },
  });
}

test('binary results stream their body with the content type, the declared length and the policy', async () => {
  const route = withBytes('img', {deadlineMs: 1000, maxBytes: KB, pool: 'img'}, async () => ({
    body: bytesStream([1, 2], [3]), length: 3, contentType: 'image/png', policy: 'image',
  }));
  const response = await route(request('/api/v2/img/w342/abcdef.png'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('content-length'), '3');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, s-maxage=31536000, immutable');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3]);
  const unknown = await withBytes('img', {deadlineMs: 1000, maxBytes: KB, pool: 'img'}, async () => ({
    body: bytesStream([4]), length: null, contentType: 'image/jpeg', policy: 'image',
  }))(request('/api/v2/img/w342/abcdef.jpg'), {});
  assert.equal(unknown.headers.get('content-length'), null);
  assert.deepEqual([...new Uint8Array(await unknown.arrayBuffer())], [4]);
});

test('internal errors and TMDB auth failures post one Sentry event each on public hosts', async () => {
  const posted: string[] = [];
  stub = stubFetch(async (input) => {
    posted.push((await input.text()).split('\n')[2]);
    return new Response('{}');
  });
  const crash = withApi('home', {deadlineMs: 1000, maxBytes: KB}, async () => {
    throw new TypeError('bug');
  });
  assert.equal((await crash(request('/api/v2/home', {'x-forwarded-host': 'yify.expo.app'}), {})).status, 500);
  const auth = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async ({budget}) => {
    budget.authFailed = true;
    throw new UpstreamError('auth', 401, null);
  });
  assert.equal((await auth(request('/api/v2/title/movie/603', {'x-forwarded-host': 'yify--v2.expo.app'}), {})).status, 502);
  assert.equal((await auth(request('/api/v2/title/movie/603'), {})).status, 502);
  assert.deepEqual(posted.map((line) => {
    const event = JSON.parse(line);
    return [event.message.formatted, event.environment, event.tags.route];
  }), [['internal', 'production', 'home'], ['tmdb_auth', 'preview', 'title']]);
});

test('wrong methods answer the 405 envelope with Allow and no-store', async () => {
  const response = methodNotAllowed('GET');
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD, OPTIONS');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {error: {code: 'method_not_allowed', message: 'The method is not allowed.'}});
});

test('request errors map to the envelope with the error cache policy', async () => {
  const bad = withApi('search', {deadlineMs: 1000, maxBytes: KB}, async () => {
    throw invalidRequest('q is missing.');
  });
  const response = await bad(request(), {});
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=3600');
  assert.equal(response.headers.get('retry-after'), null);
  assert.deepEqual(await response.json(), {error: {code: 'invalid_request', message: 'q is missing.'}});
  const missing = await withApi('title', {deadlineMs: 1000, maxBytes: KB}, async () => {
    throw notFound();
  })(request(), {});
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
});

test('upstream failures map to 404, 502, 503 and 504 with Retry-After', async () => {
  const cases: [UpstreamError, number, string, string | null][] = [
    [new UpstreamError('not_found', 404, null), 404, 'not_found', null],
    [new UpstreamError('rate_limited', 429, 120), 503, 'upstream_rate_limited', '60'],
    [new UpstreamError('rate_limited', 429, null), 503, 'upstream_rate_limited', '10'],
    [new UpstreamError('rate_limited', 429, 3600, true), 503, 'upstream_rate_limited', '3600'],
    [new UpstreamError('rate_limited', 429, 0, true), 503, 'upstream_rate_limited', '1'],
    [new UpstreamError('unavailable', 503, null), 502, 'upstream_unavailable', '30'],
    [new UpstreamError('auth', 401, null), 502, 'upstream_unavailable', '30'],
    [new UpstreamError('invalid', 200, null), 502, 'upstream_unavailable', '30'],
    [new UpstreamError('timeout', null, null), 504, 'upstream_timeout', '10'],
  ];
  for (const [error, status, code, retryAfter] of cases) {
    const response = await withApi('title', {deadlineMs: 1000, maxBytes: KB}, async () => {
      throw error;
    })(request(), {});
    assert.equal(response.status, status, error.failure);
    assert.equal(response.headers.get('retry-after'), retryAfter, error.failure);
    const body = await response.json();
    assert.equal(body.error.code, code);
    assert.equal(body.error.retryAfterSeconds, retryAfter === null ? undefined : Number(retryAfter));
    if (status >= 500) assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('unexpected errors are 500 internal, oversized bodies too, and slow handlers hit the deadline', async () => {
  const crash = await withApi('home', {deadlineMs: 1000, maxBytes: KB}, async () => {
    throw new TypeError('bug');
  })(request(), {});
  assert.equal(crash.status, 500);
  assert.equal(crash.headers.get('retry-after'), '30');
  assert.equal((await crash.json()).error.code, 'internal');
  const big = await withApi('find', {deadlineMs: 1000, maxBytes: 10}, async () => ({body: {v: 2, padding: 'x'.repeat(50)}, policy: 'mapping'}))(request(), {});
  assert.equal(big.status, 500);
  assert.ok(lines.some((line) => line.alert === 'oversize'));
  let seen: AbortSignal | null = null;
  const slow = await withApi('home', {deadlineMs: 10, maxBytes: KB}, async ({signal}) => {
    seen = signal;
    await new Promise((resolve) => setTimeout(resolve, 40));
    return {body: {v: 2}, policy: 'list'};
  })(request(), {});
  assert.equal(slow.status, 504);
  assert.equal(slow.headers.get('retry-after'), '10');
  assert.equal(seen?.aborted, true);
  await new Promise((resolve) => setTimeout(resolve, 40));
});

test('preflight answers 204 with public CORS for the desktop app, and the public host comes from X-Forwarded-Host', () => {
  const response = preflight('POST');
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('allow'), 'POST, OPTIONS');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(response.headers.get('access-control-allow-headers'), 'Accept, Content-Type, X-Yify-Client');
  assert.equal(response.headers.get('access-control-max-age'), '600');
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
  assert.equal(preflight('GET').headers.get('access-control-allow-methods'), 'GET, HEAD, OPTIONS');
  assert.equal(publicHost(request('/', {'x-forwarded-host': 'YIFY--V2.expo.app, edge'})), 'yify--v2.expo.app');
  assert.equal(publicHost(request()), 'yify.expo.app');
});

test('private routes keep every answer out of shared caches and accept the Authorization header', async () => {
  const privateHeaders = (response: Response) => [
    response.headers.get('cache-control'), response.headers.get('cdn-cache-control'), response.headers.get('vary'), response.headers.get('access-control-allow-origin'),
  ];
  const ok = withApi('anime-access', {deadlineMs: 1000, maxBytes: KB, visibility: 'private'}, async () => ({body: {v: 2, allowed: true}, policy: 'private'}));
  const success = await ok(request('/api/v2/anime/access'), {});
  assert.equal(success.status, 200);
  assert.deepEqual(privateHeaders(success), ['private, no-store', 'no-store', 'Authorization', '*']);
  const failures: [number, string, string | null][] = [];
  for (const status of [401, 403, 503] as const) {
    const refuse = withApi('anime-access', {deadlineMs: 1000, maxBytes: KB, visibility: 'private'}, async () => {
      throw new AccessError(status);
    });
    const response = await refuse(request('/api/v2/anime/access'), {});
    assert.deepEqual(privateHeaders(response), ['private, no-store', 'no-store', 'Authorization', '*'], String(status));
    const body = await response.json() as {error: {code: string}};
    failures.push([response.status, body.error.code, response.headers.get('retry-after')]);
  }
  assert.deepEqual(failures, [[401, 'unauthorized', null], [403, 'subscription_required', null], [503, 'verification_unavailable', '30']]);
  const options = preflight('GET', 'private');
  assert.equal(options.headers.get('access-control-allow-headers'), 'Accept, Authorization, Content-Type, X-Yify-Client');
  assert.deepEqual(privateHeaders(options), ['private, no-store', 'no-store', 'Authorization', '*']);
  const wrongMethod = methodNotAllowed('GET', 'private');
  assert.equal(wrongMethod.status, 405);
  assert.deepEqual(privateHeaders(wrongMethod), ['private, no-store', 'no-store', 'Authorization', '*']);
  const publicFailure = await withApi('home', {deadlineMs: 1000, maxBytes: KB}, async () => {
    throw new AccessError(401);
  })(request(), {});
  assert.equal(publicFailure.status, 401);
  assert.equal(publicFailure.headers.get('vary'), null);
  assert.equal(preflight('GET').headers.get('vary'), null);
  assert.equal(preflight('GET').headers.get('access-control-allow-headers'), 'Accept, Content-Type, X-Yify-Client');
});
