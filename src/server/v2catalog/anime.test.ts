import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createFetchBudget, UpstreamError} from '@/server/http/upstream';
import {createNyaaTransport, NyaaFeedError} from '@/server/sources/nyaa/nyaa';
import {createLoaderFetch} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {animeFailure, loadAnime} from './anime';

function failureOf(error: unknown): unknown[] {
  assert.ok(error instanceof UpstreamError);
  return [error.failure, error.status, error.retryAfterSeconds];
}

test('anime releases come from the Nyaa feed with numeric ids and metadata only', async () => {
  const upstream = createLoaderFetch();
  const budget = createFetchBudget();
  const {body} = await loadAnime({category: 'english'}, {signal: new AbortController().signal, fetch: upstream.fetch, budget,
    transport: createNyaaTransport({fetch: upstream.fetch, spacingMs: 0})});
  assert.deepEqual(upstream.urls, ['https://nyaa.si/?page=rss&c=1_2']);
  assert.equal(budget.remaining, 39);
  assert.ok(body.releases.length > 0);
  assert.ok(body.releases.every((release) => Number.isSafeInteger(release.id) && release.id > 0 && release.category === 'english'));
  assert.deepEqual(metadataViolations(body), []);
});

test('identical anime requests on one stable fetch share the Nyaa transport and its single request', async () => {
  const upstream = createLoaderFetch();
  const signal = new AbortController().signal;
  const [first, second] = await Promise.all([loadAnime({}, {signal, fetch: upstream.fetch}), loadAnime({}, {signal, fetch: upstream.fetch})]);
  assert.deepEqual(first.body, second.body);
  assert.deepEqual(upstream.urls, ['https://nyaa.si/?page=rss&c=1_0']);
});

test('Nyaa failures map onto the v2 upstream failures and keep the whole rate limit hint', async () => {
  assert.deepEqual(failureOf(animeFailure(new NyaaFeedError('rate_limited', 429, 120))), ['rate_limited', 429, 120]);
  assert.deepEqual(failureOf(animeFailure(new NyaaFeedError('rate_limited', 429, 3600))), ['rate_limited', 429, 3600]);
  assert.deepEqual(failureOf(animeFailure(new NyaaFeedError('rate_limited'))), ['rate_limited', 429, 60]);
  assert.equal((animeFailure(new NyaaFeedError('rate_limited', 429, 3600)) as UpstreamError).uncappedRetryAfter, true);
  assert.deepEqual(failureOf(animeFailure(new NyaaFeedError('http_error', 503))), ['unavailable', 503, null]);
  assert.deepEqual(failureOf(animeFailure(new NyaaFeedError('invalid_feed'))), ['unavailable', null, null]);
  assert.deepEqual(failureOf(animeFailure(new Error('private detail'))), ['unavailable', null, null]);
  const aborted = new DOMException('stopped', 'AbortError');
  assert.equal(animeFailure(aborted), aborted);
  const upstream = createLoaderFetch(() => new Response('slow down', {status: 429, headers: {'Retry-After': '30'}}));
  await assert.rejects(loadAnime({}, {signal: new AbortController().signal, fetch: upstream.fetch,
    transport: createNyaaTransport({fetch: upstream.fetch, spacingMs: 0})}), (error) => failureOf(error)[0] === 'rate_limited');
});

test('a spent budget refuses anime before any request', async () => {
  const upstream = createLoaderFetch();
  await assert.rejects(loadAnime({}, {signal: new AbortController().signal, fetch: upstream.fetch, budget: createFetchBudget(0)}),
    (error) => failureOf(error).join() === 'unavailable,,10');
  assert.deepEqual(upstream.urls, []);
});

test('a load that joins a Nyaa request already in flight spends no budget unit', async () => {
  const upstream = createLoaderFetch();
  const transport = createNyaaTransport({fetch: upstream.fetch, spacingMs: 0});
  const signal = new AbortController().signal;
  const first = createFetchBudget();
  const joined = createFetchBudget(0);
  const [leader, follower] = await Promise.all([
    loadAnime({category: 'raw'}, {signal, budget: first, transport}),
    loadAnime({category: 'raw'}, {signal, budget: joined, transport}),
  ]);
  assert.deepEqual(follower.body, leader.body);
  assert.deepEqual(upstream.urls, ['https://nyaa.si/?page=rss&c=1_4']);
  assert.equal(first.remaining, 39);
  assert.equal(joined.remaining, 0);
  const later = createFetchBudget();
  await loadAnime({category: 'raw'}, {signal, budget: later, transport});
  assert.equal(later.remaining, 39);
  assert.equal(upstream.urls.length, 2);
});

test('the load that makes the Nyaa request records it as the anime host, and a joined load or the cooldown records none', async () => {
  let now = 1000;
  let limited = false;
  const upstream = createLoaderFetch(() => {
    now += 80;
    return limited ? new Response('slow down', {status: 429, headers: {'Retry-After': '30'}}) : null;
  });
  const transport = createNyaaTransport({fetch: upstream.fetch, spacingMs: 0, now: () => now});
  const signal = new AbortController().signal;
  const leader = createFetchBudget();
  const follower = createFetchBudget();
  await Promise.all([loadAnime({}, {signal, budget: leader, transport}), loadAnime({}, {signal, budget: follower, transport})]);
  assert.deepEqual(leader.calls, [{host: 'anime', status: 200, ms: 80}]);
  assert.deepEqual(follower.calls, []);
  limited = true;
  const refused = createFetchBudget();
  await assert.rejects(loadAnime({category: 'raw'}, {signal, budget: refused, transport}), (error) => failureOf(error)[0] === 'rate_limited');
  assert.deepEqual(refused.calls, [{host: 'anime', status: 429, ms: 80}]);
  const cooling = createFetchBudget();
  await assert.rejects(loadAnime({category: 'english'}, {signal, budget: cooling, transport}), (error) => failureOf(error)[0] === 'rate_limited');
  assert.deepEqual(cooling.calls, []);
  assert.equal(upstream.urls.length, 2);
});

test('an invalid feed or an active cooldown refuses anime without spending a budget unit', async () => {
  const upstream = createLoaderFetch(() => new Response('slow down', {status: 429, headers: {'Retry-After': '30'}}));
  const transport = createNyaaTransport({fetch: upstream.fetch, spacingMs: 0});
  const signal = new AbortController().signal;
  const invalid = createFetchBudget();
  await assert.rejects(loadAnime({query: 'x'.repeat(201)}, {signal, budget: invalid, transport}), (error) => failureOf(error)[0] === 'unavailable');
  assert.equal(invalid.remaining, 40);
  const limited = createFetchBudget();
  await assert.rejects(loadAnime({}, {signal, budget: limited, transport}), (error) => failureOf(error)[0] === 'rate_limited');
  assert.equal(limited.remaining, 39);
  const cooling = createFetchBudget();
  await assert.rejects(loadAnime({category: 'english'}, {signal, budget: cooling, transport}), (error) => failureOf(error)[0] === 'rate_limited');
  assert.equal(cooling.remaining, 40);
  assert.equal(upstream.urls.length, 1);
});
