import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {getServerState} from '@/server/http/state';
import {UpstreamError} from '@/server/http/upstream';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {resetServerState} from '@/server/testing/fetchStub';
import {acquireUpstream, LIMITER_MAX_ACTIVE, LIMITER_MAX_WAIT_MS} from './limiter';

let fake: FakeClock;

beforeEach(() => {
  resetServerState();
  fake = installFakeClock();
});

afterEach(() => {
  fake.restore();
});

test('eight upstream fetches run at once, the ninth waits for a release', async () => {
  assert.equal(LIMITER_MAX_ACTIVE, 8);
  const signal = new AbortController().signal;
  const releases = await Promise.all(Array.from({length: 8}, () => acquireUpstream(signal)));
  assert.equal(getServerState().limiter.active, 8);
  let granted = false;
  const ninth = acquireUpstream(signal).then((release) => {
    granted = true;
    return release;
  });
  await fake.advance(0);
  assert.equal(granted, false);
  releases[0]();
  releases[0]();
  const release = await ninth;
  assert.equal(granted, true);
  assert.equal(getServerState().limiter.active, 8);
  release();
  for (const other of releases.slice(1)) other();
  assert.equal(getServerState().limiter.active, 0);
});

test('waiting longer than four seconds fails as timeout and an aborted waiter leaves the queue', async () => {
  const signal = new AbortController().signal;
  const releases = await Promise.all(Array.from({length: 8}, () => acquireUpstream(signal)));
  const waiting = acquireUpstream(signal);
  const failure = assert.rejects(waiting, (error: unknown) => error instanceof UpstreamError && error.failure === 'timeout');
  await fake.advance(LIMITER_MAX_WAIT_MS);
  await failure;
  const caller = new AbortController();
  const aborted = acquireUpstream(caller.signal);
  caller.abort(new Error('left'));
  await assert.rejects(aborted, /left/);
  assert.equal(getServerState().limiter.waiting.length, 0);
  for (const release of releases) release();
  assert.equal(getServerState().limiter.active, 0);
});
