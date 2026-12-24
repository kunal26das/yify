import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {QueryClient} from '@tanstack/react-query';
import {ApiError, NetworkError, TimeoutError} from '@/core/api/errors';
import {apiHealth} from '@/core/api/health';
import {
  AnimeSignedOutError, animeAccessStatus, animeKeys, animeRetry, checkAnimeAccess, isAccessRefusal, loadAnimeReleases,
} from './animeQueries';

const originalFetch = globalThis.fetch;
const TOKEN = 'header.payload.signature';
const token = async () => TOKEN;
const signedOut = async () => null;

afterEach(() => {
  globalThis.fetch = originalFetch;
  apiHealth.reset();
});

function answer(status: number, body: unknown): string[] {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(`${String(input)} ${(init?.headers as Record<string, string>).Authorization}`);
    return Response.json(body, {status, headers: status === 503 ? {'Retry-After': '30'} : {}});
  }) as typeof fetch;
  return seen;
}

test('access is allowed only when the server confirms it for the signed-in account', async () => {
  const seen = answer(200, {v: 2, allowed: true});
  assert.equal(await checkAnimeAccess(token), 'allowed');
  assert.deepEqual(seen, [`https://yify.expo.app/api/v2/anime/access Bearer ${TOKEN}`]);
});

test('a signed-out device, a refused token and a missing subscription all mean no access, without retrying', async () => {
  const seen = answer(200, {v: 2, allowed: true});
  assert.equal(await checkAnimeAccess(signedOut), 'denied');
  assert.equal(seen.length, 0);
  answer(401, {error: {code: 'unauthorized', message: 'x'}});
  assert.equal(await checkAnimeAccess(token), 'denied');
  answer(403, {error: {code: 'subscription_required', message: 'x'}});
  assert.equal(await checkAnimeAccess(token), 'denied');
});

test('an unavailable verification surfaces as an error so the screen can offer a retry', async () => {
  answer(503, {error: {code: 'verification_unavailable', message: 'x', retryAfterSeconds: 30}});
  await assert.rejects(checkAnimeAccess(token), (error: unknown) => error instanceof ApiError && error.status === 503 && !isAccessRefusal(error));
});

test('releases load with the token and refuse a signed-out device', async () => {
  const seen = answer(200, {v: 2, releases: []});
  assert.deepEqual(await loadAnimeReleases(token, {category: 'raw', query: 'moonlight'}), {v: 2, releases: []});
  assert.deepEqual(seen, [`https://yify.expo.app/api/v2/anime?category=raw&query=moonlight Bearer ${TOKEN}`]);
  await assert.rejects(loadAnimeReleases(signedOut, {category: null, query: ''}), (error: unknown) => error instanceof AnimeSignedOutError && isAccessRefusal(error));
});

test('the access status hides the entry until the session is known and the server has said yes', () => {
  assert.equal(animeAccessStatus({ready: false, uid: null}, {data: undefined, isError: false}), 'checking');
  assert.equal(animeAccessStatus({ready: true, uid: null}, {data: undefined, isError: false}), 'denied');
  assert.equal(animeAccessStatus({ready: true, uid: 'uid-1'}, {data: undefined, isError: false}), 'checking');
  assert.equal(animeAccessStatus({ready: true, uid: 'uid-1'}, {data: 'denied', isError: false}), 'denied');
  assert.equal(animeAccessStatus({ready: true, uid: 'uid-1'}, {data: 'allowed', isError: true}), 'allowed');
  assert.equal(animeAccessStatus({ready: true, uid: 'uid-1'}, {data: undefined, isError: true}), 'unavailable');
});

test('keys separate accounts, entitlements, categories and queries', () => {
  const context = {plus: 'plus', active: true, productId: 'p', expiresAt: null, willRenew: true, billingIssue: false};
  assert.deepEqual(animeKeys.access('uid-1', context), ['v2', 'anime', 'access', 'uid-1', context]);
  assert.deepEqual(animeKeys.releases('uid-1', {category: null, query: ''}), ['v2', 'anime', 'releases', 'uid-1', 'all', '']);
  assert.deepEqual(animeKeys.releases('uid-2', {category: 'raw', query: 'x'}), ['v2', 'anime', 'releases', 'uid-2', 'raw', 'x']);
});

test('the anime queries retry once, after the server hint, only when it is 30 s or less, and never a refusal', () => {
  const {retry, retryDelay} = animeRetry;
  assert.equal(retry(0, new ApiError(503, 'upstream_rate_limited', 30_000)), true);
  assert.equal(retry(1, new ApiError(503, 'upstream_rate_limited', 30_000)), false);
  assert.equal(retry(0, new ApiError(503, 'upstream_rate_limited', 30_001)), false);
  assert.equal(retry(0, new ApiError(503, 'upstream_rate_limited', 60_000)), false);
  assert.equal(retry(0, new ApiError(503, 'upstream_rate_limited', null)), false);
  assert.equal(retry(0, new ApiError(503, 'verification_unavailable', 30_000)), true);
  assert.equal(retry(0, new ApiError(429, 'rate_limited', 12_000)), true);
  assert.equal(retry(0, new ApiError(429, 'rate_limited', 45_000)), false);
  assert.equal(retry(0, new ApiError(401, 'unauthorized', null)), false);
  assert.equal(retry(0, new ApiError(403, 'subscription_required', null)), false);
  assert.equal(retry(0, new ApiError(403, 'subscription_required', 1_000)), false);
  assert.equal(retry(0, new AnimeSignedOutError()), false);
  assert.equal(retry(0, new NetworkError()), true);
  assert.equal(retry(1, new TimeoutError()), true);
  assert.equal(retry(2, new NetworkError()), false);
  assert.equal(retryDelay(0, new ApiError(503, 'upstream_rate_limited', 12_000)), 12_000);
  assert.equal(retryDelay(0, new ApiError(503, 'verification_unavailable', 30_000)), 30_000);
});

interface Reply {status: number; body: unknown; headers?: Record<string, string>}

function replies(queue: Reply[]): string[] {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    seen.push(String(input));
    const next = queue.shift();
    if (next === undefined) throw new Error('unexpected request');
    return Response.json(next.body, {status: next.status, headers: next.headers});
  }) as typeof fetch;
  return seen;
}

function watch<T>(promise: Promise<T>): {settled: boolean; value?: T; error?: unknown} {
  const state: {settled: boolean; value?: T; error?: unknown} = {settled: false};
  promise.then((value) => Object.assign(state, {settled: true, value}), (error: unknown) => Object.assign(state, {settled: true, error}));
  return state;
}

async function drain(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

const LIMITED = (seconds: string): Reply => ({
  status: 503,
  body: {error: {code: 'upstream_rate_limited', message: 'The catalog is rate limited.', retryAfterSeconds: Number(seconds)}},
  headers: {'Retry-After': seconds},
});
const RELEASES: Reply = {status: 200, body: {v: 2, releases: []}};
const RELEASES_URL = 'https://yify.expo.app/api/v2/anime?category=raw';

function releasesQuery(client: QueryClient) {
  return watch(client.fetchQuery({
    queryKey: ['anime-test', 'releases'],
    queryFn: ({signal}) => loadAnimeReleases(token, {category: 'raw', query: ''}, signal),
    ...animeRetry,
  }));
}

test('a rate-limited release list asks again once, after the server hint, and then shows the releases', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const client = new QueryClient();
  try {
    const seen = replies([LIMITED('12'), RELEASES]);
    const releases = releasesQuery(client);
    await drain();
    assert.deepEqual(seen, [RELEASES_URL]);
    t.mock.timers.tick(11_999);
    await drain();
    assert.deepEqual([seen.length, releases.settled], [1, false]);
    t.mock.timers.tick(1);
    await drain();
    assert.deepEqual(seen, [RELEASES_URL, RELEASES_URL]);
    assert.deepEqual(releases, {settled: true, value: {v: 2, releases: []}});
  } finally {
    client.clear();
  }
});

test('a second rate limit ends the retries', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const client = new QueryClient();
  try {
    const seen = replies([LIMITED('20'), LIMITED('15')]);
    const releases = releasesQuery(client);
    await drain();
    t.mock.timers.tick(20_000);
    await drain();
    assert.equal(seen.length, 2);
    assert.equal(releases.settled, true);
    assert.ok(releases.error instanceof ApiError);
    assert.deepEqual([releases.error.status, releases.error.code, releases.error.retryAfterMs], [503, 'upstream_rate_limited', 15_000]);
    t.mock.timers.tick(120_000);
    await drain();
    assert.equal(seen.length, 2);
  } finally {
    client.clear();
  }
});

test('a wait longer than 30 s shows the error at once, without a retry', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const client = new QueryClient();
  try {
    for (const seconds of ['31', '3600']) {
      const seen = replies([LIMITED(seconds)]);
      const releases = watch(client.fetchQuery({
        queryKey: ['anime-test', 'long wait', seconds],
        queryFn: ({signal}) => loadAnimeReleases(token, {category: 'raw', query: ''}, signal),
        ...animeRetry,
      }));
      await drain();
      assert.equal(releases.settled, true, seconds);
      assert.ok(releases.error instanceof ApiError && releases.error.status === 503, seconds);
      t.mock.timers.tick(7_200_000);
      await drain();
      assert.equal(seen.length, 1, seconds);
    }
  } finally {
    client.clear();
  }
});

test('a refused token or a missing subscription answers at once, with no retry', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const client = new QueryClient();
  try {
    for (const [status, code] of [[401, 'unauthorized'], [403, 'subscription_required']] as const) {
      const seen = replies([{status, body: {error: {code, message: 'x'}}}]);
      const releases = watch(client.fetchQuery({
        queryKey: ['anime-test', 'refused', status],
        queryFn: ({signal}) => loadAnimeReleases(token, {category: 'raw', query: ''}, signal),
        ...animeRetry,
      }));
      await drain();
      assert.equal(releases.settled, true, String(status));
      assert.ok(releases.error instanceof ApiError && releases.error.status === status);
      t.mock.timers.tick(120_000);
      await drain();
      assert.equal(seen.length, 1, String(status));
      const checks = replies([{status, body: {error: {code, message: 'x'}}}]);
      const access = watch(client.fetchQuery({
        queryKey: ['anime-test', 'access', status],
        queryFn: ({signal}) => checkAnimeAccess(token, signal),
        ...animeRetry,
      }));
      await drain();
      assert.deepEqual(access, {settled: true, value: 'denied'}, String(status));
      t.mock.timers.tick(120_000);
      await drain();
      assert.equal(checks.length, 1, String(status));
    }
  } finally {
    client.clear();
  }
});

test('an unavailable access check asks again once after 30 s', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const client = new QueryClient();
  try {
    const unavailable: Reply = {
      status: 503, body: {error: {code: 'verification_unavailable', message: 'x', retryAfterSeconds: 30}}, headers: {'Retry-After': '30'},
    };
    const seen = replies([unavailable, {status: 200, body: {v: 2, allowed: true}}]);
    const access = watch(client.fetchQuery({queryKey: ['anime-test', 'access'], queryFn: ({signal}) => checkAnimeAccess(token, signal), ...animeRetry}));
    await drain();
    t.mock.timers.tick(29_999);
    await drain();
    assert.deepEqual([seen.length, access.settled], [1, false]);
    t.mock.timers.tick(1);
    await drain();
    assert.deepEqual(access, {settled: true, value: 'allowed'});
    assert.equal(seen.length, 2);
  } finally {
    client.clear();
  }
});
