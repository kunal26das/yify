import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return {promise, resolve, reject};
}

test('response cache evicts least recently used results and expires from response completion', async (t) => {
  const {ResponseCache} = loadTs<typeof import('@/server/sources/http/responseCache')>('src/server/sources/http/responseCache.ts');
  const cache = new ResponseCache(2);
  const response = deferred<number>();
  let now = 0;
  let requests = 0;
  t.mock.method(Date, 'now', () => now);
  const load = async () => { requests += 1; return requests; };
  const initial = cache.getOrLoad('a', 100, () => response.promise);
  now = 200;
  assert.equal(cache.getOrLoad('a', 100, load), initial, 'a slow pending request stays shared');
  response.resolve(1);
  await initial;
  now = 250;
  assert.equal(await cache.getOrLoad('a', 100, load), 1, 'TTL starts when the response arrives');
  await cache.getOrLoad('b', 100, load);
  await cache.getOrLoad('a', 100, load);
  await cache.getOrLoad('c', 100, load);
  await cache.getOrLoad('b', 100, load);
  assert.equal(requests, 3, 'the least recently used b entry was evicted');
});

test('an older evicted failure cannot evict its replacement request', async () => {
  const {ResponseCache} = loadTs<typeof import('@/server/sources/http/responseCache')>('src/server/sources/http/responseCache.ts');
  const cache = new ResponseCache(1);
  const older = deferred<string>();
  const first = cache.getOrLoad('a', 1000, () => older.promise);
  const rejected = assert.rejects(first, /older request failed/);
  await cache.getOrLoad('b', 1000, async () => 'b');
  const replacement = cache.getOrLoad('a', 1000, async () => 'new a');
  older.reject(new Error('older request failed'));
  await rejected;
  await replacement;
  assert.equal(await cache.getOrLoad('a', 1000, async () => assert.fail('replacement was evicted')), 'new a');
});
