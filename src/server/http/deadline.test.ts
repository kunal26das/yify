import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {LogCapture} from '@/server/testing/capture';
import {apiLines, captureLogs} from '@/server/testing/capture';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {assertActive, DeadlineError, linkSignals, startDeadline, withSignal} from './deadline';
import {fetchJson} from './fetchJson';
import {BODY_READ_MS, KB, withApi} from './respond';
import {getServerState} from './state';
import {UpstreamError} from './upstream';

let fake: FakeClock;
let logs: LogCapture;
let stub: FetchStub | null = null;

beforeEach(() => {
  resetServerState();
  fake = installFakeClock();
  logs = captureLogs();
});

afterEach(() => {
  stub?.restore();
  stub = null;
  logs.restore();
  fake.restore();
});

const IP = '192.0.2.1';

function request(path = '/api/v2/title/movie/603?region=IN', init: RequestInit = {}): Request {
  return new Request(`https://yify.expo.app${path}`, {...init, headers: {'X-Real-IP': IP, ...(init.headers as Record<string, string> | undefined)}});
}

function active(): number {
  const bucket = getServerState().admission.get(`json|${IP}`) as {active: number} | undefined;
  return bucket?.active ?? 0;
}

function upstream(url: string, signal: AbortSignal) {
  return fetchJson({url, host: 'tmdb', timeoutMs: 8000, signal, classify: () => new UpstreamError('invalid', 500, null)});
}

test('the deadline aborts the actual upstream fetch and releases capacity after the rejection settles', async () => {
  let seen: AbortSignal | undefined;
  stub = stubFetch((input) => new Promise((_, reject) => {
    seen = input.signal;
    input.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  }));
  const route = withApi('title', {deadlineMs: 5, maxBytes: KB}, async ({signal}) => {
    await upstream('https://tmdb.test/3/movie/603', signal);
    return {body: {}, policy: 'detail'};
  });
  const pending = route(request(), {});
  await fake.advance(5);
  const response = await pending;
  assert.equal(response.status, 504);
  assert.equal(seen?.aborted, true);
  assert.equal((await response.json()).error.code, 'upstream_timeout');
  await fake.advance(0);
  assert.equal(active(), 0);
});

test('caller cancellation answers at once and holds capacity until an abort-ignoring fetch actually settles', async () => {
  const caller = new AbortController();
  let resolveFetch: (value: Response) => void = () => undefined;
  let started: () => void = () => undefined;
  const fetchStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let calls = 0;
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async ({signal}) => {
    calls += 1;
    await new Promise<Response>((resolve) => {
      resolveFetch = resolve;
      started();
    });
    signal.throwIfAborted();
    return {body: {}, policy: 'detail'};
  });
  const result = route(request('/api/v2/title/movie/603?region=IN', {signal: caller.signal}), {});
  await fetchStarted;
  caller.abort();
  assert.equal((await result).status, 504);
  assert.equal(active(), 1);
  resolveFetch(Response.json({}));
  await fake.advance(0);
  assert.equal(calls, 1);
  assert.equal(active(), 0);
});

test('request cancellation stays connected while the upstream response body is being read', async () => {
  let bodyAborted = false;
  stub = stubFetch(async (input) => new Response(new ReadableStream({
    start(stream) {
      input.signal.addEventListener('abort', () => {
        bodyAborted = true;
        stream.error(new DOMException('Aborted', 'AbortError'));
      }, {once: true});
    },
  })));
  const route = withApi('title', {deadlineMs: 5, maxBytes: KB}, async ({signal}) => {
    await upstream('https://tmdb.test/3/movie/603', signal);
    return {body: {}, policy: 'detail'};
  });
  const pending = route(request(), {});
  await fake.advance(5);
  assert.equal((await pending).status, 504);
  assert.equal(bodyAborted, true);
});

test('simultaneous requests do not share another caller’s cancellable upstream promise', async () => {
  const caller = new AbortController();
  const pending: {signal: AbortSignal; resolve: (value: Response) => void}[] = [];
  stub = stubFetch((input) => new Promise<Response>((resolve, reject) => {
    pending.push({signal: input.signal, resolve});
    input.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  }));
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async ({signal}) => {
    const {body} = await upstream('https://tmdb.test/3/movie/603', signal);
    return {body, policy: 'detail'};
  });
  const first = route(request('/api/v2/title/movie/603?region=IN', {signal: caller.signal}), {});
  const second = route(request(), {});
  await fake.advance(0);
  assert.equal(pending.length, 2);
  caller.abort();
  assert.equal((await first).status, 504);
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(pending[1].signal.aborted, false);
  pending[1].resolve(Response.json({title: 'A film'}));
  const response = await second;
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {title: 'A film'});
});

test('the log line tells a caller that closed the request from a deadline that passed, while both answer 504', async () => {
  const route = withApi('anime', {deadlineMs: 50, maxBytes: KB, visibility: 'private'}, async ({signal}) => {
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true}));
    return {body: {}, policy: 'private'};
  });
  const caller = new AbortController();
  const closed = route(request('/api/v2/anime', {signal: caller.signal}), {});
  await fake.advance(10);
  caller.abort();
  const closedResponse = await closed;
  assert.equal(closedResponse.status, 504);
  assert.equal((await closedResponse.json()).error.code, 'upstream_timeout');
  const expired = route(request('/api/v2/anime'), {});
  await fake.advance(50);
  assert.equal((await expired).status, 504);
  const late = new AbortController();
  const timedOut = route(request('/api/v2/anime', {signal: late.signal}), {});
  await fake.advance(50);
  late.abort();
  assert.equal((await timedOut).status, 504);
  const before = new AbortController();
  before.abort();
  assert.equal((await route(request('/api/v2/anime', {signal: before.signal}), {})).status, 504);
  const lines = apiLines(logs);
  assert.deepEqual(lines.map(({route: name, status, code}) => [name, status, code ?? null]), [
    ['anime', 499, null],
    ['anime', 504, 'upstream_timeout'],
    ['anime', 504, 'upstream_timeout'],
    ['anime', 499, null],
  ]);
  assert.equal(lines.filter((line) => 'code' in line).length, 2);
});

test('the deadline records whether its caller closed it before the timer expired', async () => {
  const caller = new AbortController();
  const closed = startDeadline(10, caller.signal);
  caller.abort();
  assert.equal(closed.isExpired(), true);
  assert.equal(closed.closedByCaller(), true);
  closed.dispose();
  const late = new AbortController();
  const timedOut = startDeadline(10, late.signal);
  await fake.advance(10);
  late.abort();
  assert.equal(timedOut.isExpired(), true);
  assert.equal(timedOut.closedByCaller(), false);
  timedOut.dispose();
  const gone = new AbortController();
  gone.abort();
  const already = startDeadline(10, gone.signal);
  assert.equal(already.closedByCaller(), true);
  already.dispose();
  const alone = startDeadline(10);
  await fake.advance(10);
  assert.equal(alone.closedByCaller(), false);
  alone.dispose();
});

test('linked signals keep each existing timeout as well as the overall deadline', () => {
  const overall = new AbortController();
  const local = new AbortController();
  const combined = linkSignals(overall.signal, null, local.signal, undefined);
  assert.equal(combined?.aborted, false);
  local.abort();
  assert.equal(combined?.aborted, true);
  assert.equal(overall.signal.aborted, false);
  assert.equal(linkSignals(), undefined);
  assert.equal(linkSignals(overall.signal), overall.signal);
});

test('already cancelled requests never reach the handler and release the acquired lease', async () => {
  const caller = new AbortController();
  caller.abort();
  let initialized = false;
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async () => {
    initialized = true;
    return {body: {}, policy: 'detail'};
  });
  assert.equal((await route(request('/api/v2/title/movie/603?region=IN', {signal: caller.signal}), {})).status, 504);
  assert.equal(initialized, false);
  await fake.advance(0);
  assert.equal(active(), 0);
});

test('handler failures release capacity and keep errors generic', async () => {
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, () => {
    throw new Error('private upstream configuration');
  });
  const response = await route(request(), {});
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {error: {code: 'internal', message: 'Unexpected server error.', retryAfterSeconds: 30}});
  assert.equal(active(), 0);
  assert.equal(logs.raw.some((line) => line.includes('private upstream configuration')), false);
});

function bucket(): {tokens: number; active: number} {
  return getServerState().admission.get(`json|${IP}`) as {tokens: number; active: number};
}

function post(body: BodyInit, init: RequestInit = {}): Request {
  return request('/api/v2/availability', {method: 'POST', body, duplex: 'half', ...init, headers: {'Content-Type': 'application/json'}} as RequestInit);
}

test('a POST takes one admission token before its body is read and the rest of its cost after it', async () => {
  let reached = 0;
  const route = withApi('availability', {deadlineMs: 1000, maxBytes: KB, cost: () => 3}, async () => {
    reached += 1;
    assert.equal(active(), 3);
    return {body: {}, policy: 'availability'};
  });
  const invalid = await route(post('{'), {});
  assert.equal(invalid.status, 400);
  assert.deepEqual([bucket().tokens, bucket().active], [119, 0]);
  assert.equal((await route(post('{}'), {})).status, 200);
  assert.deepEqual([bucket().tokens, bucket().active], [116, 0]);
  getServerState().admission.set(`json|${IP}`, {tokens: 0, updatedAt: fake.now(), active: 0});
  let pulled = 0;
  const unread = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new TextEncoder().encode('{}'));
      controller.close();
    },
  }, {highWaterMark: 0});
  const denied = await route(post(unread), {});
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('retry-after'), '1');
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.equal(denied.headers.get('access-control-allow-origin'), '*');
  assert.equal(denied.headers.get('access-control-expose-headers'), 'Retry-After');
  assert.deepEqual(await denied.json(), {error: {code: 'rate_limited', message: 'Too many requests.', retryAfterSeconds: 1}});
  assert.equal(pulled, 0);
  getServerState().admission.set(`json|${IP}`, {tokens: 2, updatedAt: fake.now(), active: 0});
  const short = await route(post('{}'), {});
  assert.equal(short.status, 429);
  assert.deepEqual([bucket().tokens, bucket().active], [1, 0]);
  assert.equal(reached, 1);
});

test('a chunked POST over 16 KiB answers 413 after reading at most the cap plus one chunk', async () => {
  let pulled = 0;
  let cancelled = false;
  const chunk = 8192;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += chunk;
      controller.enqueue(new Uint8Array(chunk).fill(32));
    },
    cancel() {
      cancelled = true;
    },
  }, {highWaterMark: 0});
  let reached = false;
  const route = withApi('availability', {deadlineMs: 1000, maxBytes: KB, cost: () => 1}, async () => {
    reached = true;
    return {body: {}, policy: 'availability'};
  });
  const response = await route(post(endless), {});
  assert.equal(response.status, 413);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).error.code, 'payload_too_large');
  assert.equal(cancelled, true);
  assert.ok(pulled <= 16_384 + 2 * chunk, `pulled ${pulled} bytes`);
  assert.equal(reached, false);
  assert.equal(active(), 0);
});

interface StalledBody {
  stream: ReadableStream<Uint8Array>;
  cancels(): number;
}

function stalledBody(): StalledBody {
  let sent = false;
  let cancels = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return new Promise<void>(() => undefined);
      sent = true;
      controller.enqueue(new TextEncoder().encode('{"region":"IN","keys":['));
    },
    cancel() {
      cancels += 1;
    },
  }, {highWaterMark: 0});
  return {stream, cancels: () => cancels};
}

function isolateActive(): number {
  return (getServerState().admission.get('isolate') as {active: number}).active;
}

test('a POST body that stalls past the deadline answers 504, is cancelled and returns its lease at once', async () => {
  let reached = 0;
  const route = withApi('availability', {deadlineMs: 50, maxBytes: KB, cost: () => 1}, async () => {
    reached += 1;
    return {body: {}, policy: 'availability'};
  });
  const genres = withApi('genres', {deadlineMs: 1000, maxBytes: KB}, async () => ({body: {genres: []}, policy: 'reference'}));
  const first = stalledBody();
  const pending = route(post(first.stream), {});
  await fake.advance(0);
  assert.deepEqual([active(), isolateActive()], [1, 1]);
  await fake.advance(50);
  const response = await pending;
  assert.equal(response.status, 504);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).error.code, 'upstream_timeout');
  assert.deepEqual([active(), isolateActive()], [0, 0]);
  assert.equal(first.cancels(), 1);
  const bodies = Array.from({length: 16}, stalledBody);
  const stalled = bodies.map((body) => route(post(body.stream), {}));
  await fake.advance(0);
  assert.deepEqual([active(), isolateActive()], [16, 16]);
  assert.equal((await genres(request('/api/v2/genres'), {})).status, 429);
  await fake.advance(50);
  assert.deepEqual((await Promise.all(stalled)).map((answer) => answer.status), Array.from({length: 16}, () => 504));
  assert.deepEqual([active(), isolateActive()], [0, 0]);
  assert.deepEqual(bodies.map((body) => body.cancels()), Array.from({length: 16}, () => 1));
  assert.equal((await genres(request('/api/v2/genres'), {})).status, 200);
  assert.equal(reached, 0);
});

test('a POST body that stalls for BODY_READ_MS answers 504 and returns its lease long before the route deadline', async () => {
  let reached = 0;
  const route = withApi('availability', {deadlineMs: 20_000, maxBytes: KB, cost: () => 1}, async () => {
    reached += 1;
    return {body: {}, policy: 'availability'};
  });
  const body = stalledBody();
  const pending = route(post(body.stream), {});
  await fake.advance(0);
  assert.deepEqual([active(), isolateActive()], [1, 1]);
  await fake.advance(BODY_READ_MS - 1);
  assert.deepEqual([active(), isolateActive()], [1, 1]);
  await fake.advance(1);
  const response = await pending;
  assert.deepEqual([active(), isolateActive()], [0, 0]);
  assert.equal(fake.now() - Date.UTC(2026, 11, 15, 10, 0, 0), BODY_READ_MS);
  assert.equal(response.status, 504);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('retry-after'), '10');
  assert.deepEqual(await response.json(), {error: {code: 'upstream_timeout', message: 'The request took too long.', retryAfterSeconds: 10}});
  assert.equal(body.cancels(), 1);
  assert.equal(reached, 0);
  assert.equal(fake.pending(), 0);
});

test('a slow POST body that completes inside BODY_READ_MS still reaches the handler', async () => {
  const chunks = ['{"region":', '"IN",', '"keys":[]}'];
  let index = 0;
  const slow = new ReadableStream<Uint8Array>({
    pull(controller) {
      return new Promise<void>((resolve) => {
        fake.schedule(() => {
          controller.enqueue(new TextEncoder().encode(chunks[index]));
          index += 1;
          if (index === chunks.length) controller.close();
          resolve();
        }, (BODY_READ_MS - 200) / chunks.length);
      });
    },
  }, {highWaterMark: 0});
  let seen: unknown;
  const route = withApi('availability', {deadlineMs: 20_000, maxBytes: KB, cost: () => 1}, async ({body}) => {
    seen = body;
    return {body: {}, policy: 'availability'};
  });
  const pending = route(post(slow), {});
  await fake.advance(BODY_READ_MS);
  assert.equal((await pending).status, 200);
  assert.deepEqual(seen, {region: 'IN', keys: []});
  assert.deepEqual([active(), isolateActive()], [0, 0]);
  assert.equal(fake.pending(), 0);
});

test('the lease returns at the deadline even when a cancelled body read never settles', async () => {
  let cancels = 0;
  const reader = {read: () => new Promise<never>(() => undefined), cancel: async () => {
    cancels += 1;
  }};
  const stuck = {
    method: 'POST',
    url: 'https://yify.expo.app/api/v2/availability',
    headers: new Headers({'Content-Type': 'application/json', 'X-Real-IP': IP}),
    signal: new AbortController().signal,
    body: {getReader: () => reader},
  } as unknown as Request;
  const route = withApi('availability', {deadlineMs: 50, maxBytes: KB, cost: () => 1}, async () => ({body: {}, policy: 'availability'}));
  const pending = route(stuck, {});
  await fake.advance(0);
  assert.equal(active(), 1);
  await fake.advance(50);
  assert.equal((await pending).status, 504);
  assert.deepEqual([active(), isolateActive(), cancels], [0, 0, 1]);
});

test('successful work releases capacity once and detaches later caller cancellation', async () => {
  const caller = new AbortController();
  let seen: AbortSignal | undefined;
  const route = withApi('title', {deadlineMs: 1000, maxBytes: KB}, async ({signal}) => {
    seen = signal;
    return {body: {}, policy: 'detail'};
  });
  assert.equal((await route(request('/api/v2/title/movie/603?region=IN', {signal: caller.signal}), {})).status, 200);
  assert.equal(active(), 0);
  caller.abort();
  assert.equal(seen?.aborted, false);
  assert.equal(fake.pending(), 0);
});

test('the deadline helpers expire once and assert activity before and after work', async () => {
  const deadline = startDeadline(10);
  assert.equal(deadline.isExpired(), false);
  await fake.advance(10);
  assert.equal(deadline.isExpired(), true);
  assert.ok(deadline.signal.reason instanceof DeadlineError);
  await assert.rejects(deadline.expired, DeadlineError);
  assert.throws(() => assertActive(deadline.signal), DeadlineError);
  await assert.rejects(withSignal(deadline.signal, async () => 1), DeadlineError);
  const live = new AbortController();
  assert.equal(await withSignal(live.signal, async () => 2), 2);
  await assert.rejects(withSignal(live.signal, async () => {
    live.abort();
    return 3;
  }), DeadlineError);
  deadline.dispose();
});
