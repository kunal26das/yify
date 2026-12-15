import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {CACHE_MAX_BYTES, CACHE_MAX_ENTRIES, cached, combineSources, NEGATIVE_MAX_MS, STALE_MS} from './lastGood';
import {getServerState} from './state';
import {UpstreamError} from './upstream';

let fake: FakeClock;

beforeEach(() => {
  resetServerState();
  fake = installFakeClock();
});

afterEach(() => {
  fake.restore();
});

const MINUTE = 60_000;

test('a fresh hit is memory, a miss is upstream and concurrent misses share one load', async () => {
  let loads = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const load = async () => {
    loads += 1;
    await gate;
    return {value: 'v1', bytes: 2};
  };
  const first = cached('k', MINUTE, load);
  const second = cached('k', MINUTE, load);
  release();
  assert.deepEqual(await first, {value: 'v1', source: 'upstream'});
  assert.deepEqual(await second, {value: 'v1', source: 'upstream'});
  assert.deepEqual(await cached('k', MINUTE, load), {value: 'v1', source: 'memory'});
  assert.equal(loads, 1);
});

test('a failure after one success returns last-good for seven days, then rethrows', async () => {
  assert.deepEqual(await cached('k', MINUTE, async () => ({value: 'good', bytes: 4})), {value: 'good', source: 'upstream'});
  await fake.advance(MINUTE);
  const failing = async (): Promise<{value: string; bytes: number}> => {
    throw new UpstreamError('unavailable', 503, null);
  };
  assert.deepEqual(await cached('k', MINUTE, failing), {value: 'good', source: 'last-good'});
  await fake.advance(STALE_MS);
  await assert.rejects(cached('k', MINUTE, failing), (error: unknown) => error instanceof UpstreamError && error.failure === 'unavailable');
});

test('not_found stores a negative entry for at most an hour', async () => {
  let loads = 0;
  const missing = async (): Promise<{value: string; bytes: number}> => {
    loads += 1;
    throw new UpstreamError('not_found', 404, null);
  };
  await assert.rejects(cached('gone', 6 * 60 * MINUTE, missing), (error: unknown) => error instanceof UpstreamError && error.failure === 'not_found');
  await assert.rejects(cached('gone', 6 * 60 * MINUTE, missing));
  assert.equal(loads, 1);
  await fake.advance(NEGATIVE_MAX_MS);
  await assert.rejects(cached('gone', 6 * 60 * MINUTE, missing));
  assert.equal(loads, 2);
});

test('one waiter leaving does not abort the shared load; the last one leaving does', async () => {
  let loadSignal: AbortSignal | undefined;
  let finish: () => void = () => undefined;
  const load = (signal: AbortSignal) => new Promise<{value: string; bytes: number}>((resolve) => {
    loadSignal = signal;
    finish = () => resolve({value: 'ok', bytes: 2});
  });
  const a = new AbortController();
  const b = new AbortController();
  const first = cached('shared', MINUTE, load, a.signal);
  const second = cached('shared', MINUTE, load, b.signal);
  a.abort(new Error('a left'));
  await assert.rejects(first, /a left/);
  assert.equal(loadSignal?.aborted, false);
  finish();
  assert.deepEqual(await second, {value: 'ok', source: 'upstream'});
  const c = new AbortController();
  const third = cached('other', MINUTE, load, c.signal);
  c.abort(new Error('c left'));
  await assert.rejects(third, /c left/);
  assert.equal(loadSignal?.aborted, true);
});

test('the LRU keeps at most 400 entries and 24 MB, evicting the least recently used', async () => {
  assert.equal(CACHE_MAX_ENTRIES, 400);
  assert.equal(CACHE_MAX_BYTES, 24_000_000);
  for (let index = 0; index < CACHE_MAX_ENTRIES + 5; index += 1) {
    await cached(`entry-${index}`, MINUTE, async () => ({value: index, bytes: 10}));
    if (index === 0) await cached('entry-0', MINUTE, async () => ({value: -1, bytes: 10}));
  }
  const map = getServerState().cache;
  assert.equal(map.size, CACHE_MAX_ENTRIES);
  assert.equal(map.has('entry-1'), false);
  await cached('big-1', MINUTE, async () => ({value: 'a', bytes: 13_000_000}));
  await cached('big-2', MINUTE, async () => ({value: 'b', bytes: 13_000_000}));
  assert.equal(map.has('big-1'), false);
  assert.equal(map.has('big-2'), true);
});

test('combined sources prefer last-good, then upstream', () => {
  assert.equal(combineSources(['memory', 'last-good', 'upstream']), 'last-good');
  assert.equal(combineSources(['memory', 'memory']), 'memory');
  assert.equal(combineSources(['memory', 'upstream']), 'upstream');
  assert.equal(combineSources([]), 'upstream');
});
