import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {ApiError, NetworkError, TimeoutError} from '@/core/api/errors';
import {AnimeSignedOutError, animeAccessStatus, animeKeys, checkAnimeAccess, isAccessRefusal, loadAnimeReleases, retryTransient} from './animeQueries';

const originalFetch = globalThis.fetch;
const TOKEN = 'header.payload.signature';
const token = async () => TOKEN;
const signedOut = async () => null;

afterEach(() => {
  globalThis.fetch = originalFetch;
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

test('only transport failures retry, and keys separate accounts, entitlements, categories and queries', () => {
  assert.equal(retryTransient(0, new NetworkError()), true);
  assert.equal(retryTransient(1, new TimeoutError()), true);
  assert.equal(retryTransient(2, new NetworkError()), false);
  assert.equal(retryTransient(0, new ApiError(503, 'verification_unavailable', 30_000)), false);
  const context = {plus: 'plus', active: true, productId: 'p', expiresAt: null, willRenew: true, billingIssue: false};
  assert.deepEqual(animeKeys.access('uid-1', context), ['v2', 'anime', 'access', 'uid-1', context]);
  assert.deepEqual(animeKeys.releases('uid-1', {category: null, query: ''}), ['v2', 'anime', 'releases', 'uid-1', 'all', '']);
  assert.deepEqual(animeKeys.releases('uid-2', {category: 'raw', query: 'x'}), ['v2', 'anime', 'releases', 'uid-2', 'raw', 'x']);
});
