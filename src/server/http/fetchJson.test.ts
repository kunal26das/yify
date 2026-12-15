import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {stubFetch} from '@/server/testing/fetchStub';
import type {JsonRequest} from './fetchJson';
import {fetchJson, NETWORK_RETRY_DELAY_MS, UPSTREAM_MAX_BYTES} from './fetchJson';
import {createFetchBudget, UpstreamError} from './upstream';

let fake: FakeClock;
let stub: FetchStub | null = null;

beforeEach(() => {
  fake = installFakeClock();
});

afterEach(() => {
  stub?.restore();
  stub = null;
  fake.restore();
});

function jsonRequest(overrides: Partial<JsonRequest> = {}): JsonRequest {
  return {
    url: 'https://upstream.test/data',
    host: 'tmdb',
    timeoutMs: 8000,
    signal: new AbortController().signal,
    budget: createFetchBudget(),
    classify: (response) => new UpstreamError(response.status === 404 ? 'not_found' : 'unavailable', response.status, null),
    ...overrides,
  };
}

test('a network failure is retried once after 250 ms, each attempt spends budget and is traced', async () => {
  let calls = 0;
  stub = stubFetch(() => {
    calls += 1;
    if (calls === 1) throw new TypeError('fetch failed');
    return Response.json({ok: true});
  });
  const request = jsonRequest();
  const pending = fetchJson(request);
  await fake.advance(NETWORK_RETRY_DELAY_MS - 1);
  assert.equal(calls, 1);
  await fake.advance(1);
  assert.deepEqual((await pending).body, {ok: true});
  assert.equal(calls, 2);
  assert.equal(request.budget?.remaining, 38);
  assert.deepEqual(request.budget?.calls.map((call) => [call.host, call.status]), [['tmdb', null], ['tmdb', 200]]);
  assert.equal(stub.requests[0].headers.get('accept'), 'application/json');
});

test('two network failures are unavailable, HTTP errors are never retried', async () => {
  stub = stubFetch(() => {
    throw new TypeError('fetch failed');
  });
  const pending = fetchJson(jsonRequest());
  const failure = assert.rejects(pending, (error: unknown) => error instanceof UpstreamError && error.failure === 'unavailable');
  await fake.advance(NETWORK_RETRY_DELAY_MS);
  await failure;
  stub.restore();
  stub = stubFetch(() => new Response('{}', {status: 503}));
  await assert.rejects(fetchJson(jsonRequest()), (error: unknown) => error instanceof UpstreamError && error.failure === 'unavailable' && error.status === 503);
  assert.equal(stub.requests.length, 1);
});

test('the attempt timeout is a timeout failure and the caller abort is rethrown as is', async () => {
  stub = stubFetch((input) => new Promise((_, reject) => {
    input.signal.addEventListener('abort', () => reject(input.signal.reason), {once: true});
  }));
  const pending = fetchJson(jsonRequest({timeoutMs: 8000}));
  const failure = assert.rejects(pending, (error: unknown) => error instanceof UpstreamError && error.failure === 'timeout');
  await fake.advance(8000);
  await failure;
  const caller = new AbortController();
  const aborted = fetchJson(jsonRequest({signal: caller.signal}));
  await fake.advance(0);
  caller.abort(new Error('caller left'));
  await assert.rejects(aborted, /caller left/);
});

test('a stalled upstream body that ignores the abort still ends at the attempt timeout and at the caller abort, and is cancelled', async () => {
  let cancels = 0;
  stub = stubFetch(() => {
    let sent = false;
    return new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) return new Promise<void>(() => undefined);
        sent = true;
        controller.enqueue(new TextEncoder().encode('{"results":['));
      },
      cancel() {
        cancels += 1;
      },
    }, {highWaterMark: 0}));
  });
  let settled = false;
  const timedOut = fetchJson(jsonRequest({timeoutMs: 8000})).finally(() => {
    settled = true;
  });
  const failure = assert.rejects(timedOut, (error: unknown) => error instanceof UpstreamError && error.failure === 'timeout');
  await fake.advance(8000);
  assert.equal(settled, true);
  await failure;
  assert.equal(cancels, 1);
  const caller = new AbortController();
  const aborted = fetchJson(jsonRequest({signal: caller.signal}));
  await fake.advance(0);
  caller.abort(new Error('caller left'));
  await assert.rejects(aborted, /caller left/);
  assert.equal(cancels, 2);
});

test('bodies above the cap are invalid by content-length and by streamed bytes; bad JSON is invalid', async () => {
  stub = stubFetch(() => new Response('{}', {headers: {'Content-Length': String(UPSTREAM_MAX_BYTES + 1)}}));
  await assert.rejects(fetchJson(jsonRequest()), (error: unknown) => error instanceof UpstreamError && error.failure === 'invalid');
  stub.restore();
  stub = stubFetch(() => new Response(JSON.stringify({padding: 'x'.repeat(100)})));
  await assert.rejects(fetchJson(jsonRequest({maxBytes: 50})), (error: unknown) => error instanceof UpstreamError && error.failure === 'invalid');
  stub.restore();
  stub = stubFetch(() => new Response('not json'));
  await assert.rejects(fetchJson(jsonRequest()), (error: unknown) => error instanceof UpstreamError && error.failure === 'invalid');
});

test('a spent budget throws before fetching', async () => {
  stub = stubFetch(() => Response.json({}));
  await assert.rejects(fetchJson(jsonRequest({budget: createFetchBudget(0)})),
    (error: unknown) => error instanceof UpstreamError && error.failure === 'unavailable' && error.retryAfterSeconds === 10);
  assert.equal(stub.requests.length, 0);
});
