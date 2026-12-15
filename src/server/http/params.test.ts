import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  availabilityRequest,
  discoverParams,
  genresParam,
  idParam,
  imageFileParam,
  imageSizeParam,
  imdbIdParam,
  MAX_BODY_BYTES,
  monetizationParam,
  pageParam,
  queryParams,
  ratingParam,
  readJsonBody,
  regionParam,
  RequestError,
  resolveRequest,
  searchQueryParam,
  seasonParam,
  v1IdParam,
} from './params';

function rejects(work: () => unknown, status: number): void {
  assert.throws(work, (error: unknown) => error instanceof RequestError && error.status === status);
}

test('unknown and duplicated query parameters are rejected', () => {
  assert.deepEqual(queryParams(new URL('https://x/api/v2/home?region=IN'), ['region']), {region: 'IN'});
  rejects(() => queryParams(new URL('https://x/api/v2/home?region=IN&debug=1'), ['region']), 400);
  rejects(() => queryParams(new URL('https://x/api/v2/home?region=IN&region=US'), ['region']), 400);
});

test('path and query values follow the validation table', () => {
  assert.equal(regionParam('IN'), 'IN');
  for (const value of [undefined, 'in', 'IND', 'I1']) rejects(() => regionParam(value), 400);
  assert.equal(idParam('2147483647'), 2147483647);
  for (const value of ['0', '01', '2147483648', '12a', undefined]) rejects(() => idParam(value), 400);
  assert.equal(seasonParam('0'), 0);
  assert.equal(seasonParam('500'), 500);
  for (const value of ['501', '00', '-1']) rejects(() => seasonParam(value), 400);
  assert.equal(pageParam(undefined), 1);
  assert.equal(pageParam('500'), 500);
  for (const value of ['0', '501', '1.5']) rejects(() => pageParam(value), 400);
  assert.equal(searchQueryParam('  Dune   Part   Two '), 'Dune Part Two');
  for (const value of [undefined, '   ', 'a'.repeat(101), 'bad\u0007']) rejects(() => searchQueryParam(value), 400);
  assert.deepEqual(genresParam('28,12'), [28, 12]);
  for (const value of ['28,28', '1,2,3,4,5,6', 'x', '0']) rejects(() => genresParam(value), 400);
  assert.deepEqual(monetizationParam('stream,free'), ['stream', 'free']);
  for (const value of ['stream,stream', 'flatrate', '']) rejects(() => monetizationParam(value), 400);
  assert.equal(ratingParam('7.5'), 7.5);
  for (const value of ['7.2', '11', '10.5']) rejects(() => ratingParam(value), 400);
  assert.equal(imdbIdParam('tt0133093'), 'tt0133093');
  rejects(() => imdbIdParam('tt12'), 400);
  assert.equal(v1IdParam('8462'), 8462);
  assert.equal(imageSizeParam('w342'), 'w342');
  rejects(() => imageSizeParam('original'), 400);
  assert.equal(imageFileParam('abcdef.jpg'), 'abcdef.jpg');
  rejects(() => imageFileParam('logo.svg'), 400);
});

test('discover checks the year range and needs a region with service filters', () => {
  const parsed = discoverParams(new URL('https://x/api/v2/discover?type=tv&page=2&genres=18&providers=8,119&region=IN&sort=release&year_from=1990&year_to=1999&rating_min=7&lang=hi'));
  assert.equal(parsed.page, 2);
  assert.deepEqual(parsed.params, {type: 'tv', genres: [18], providers: [8, 119], monetization: [], region: 'IN', sort: 'release',
    yearFrom: 1990, yearTo: 1999, ratingMin: 7, language: 'hi'});
  rejects(() => discoverParams(new URL('https://x/api/v2/discover?type=movie&year_from=2000&year_to=1999')), 400);
  rejects(() => discoverParams(new URL('https://x/api/v2/discover?type=movie&providers=8')), 400);
  rejects(() => discoverParams(new URL('https://x/api/v2/discover?type=anime')), 400);
  rejects(() => discoverParams(new URL('https://x/api/v2/discover?type=movie&sort=seeds')), 400);
});

function jsonRequest(body: string, type = 'application/json'): Request {
  return new Request('https://x/api/v2/availability', {method: 'POST', headers: {'Content-Type': type}, body});
}

test('POST bodies must be JSON and at most 16 KiB', async () => {
  assert.deepEqual(await readJsonBody(jsonRequest('{"a":1}', 'application/json; charset=utf-8')), {a: 1});
  await assert.rejects(readJsonBody(jsonRequest('{"a":1}', 'text/plain')), (error: unknown) => error instanceof RequestError && error.status === 400);
  await assert.rejects(readJsonBody(jsonRequest('{"a":')), (error: unknown) => error instanceof RequestError && error.status === 400);
  await assert.rejects(readJsonBody(jsonRequest(`"${'x'.repeat(16_384)}"`)), (error: unknown) => error instanceof RequestError && error.status === 413);
});

interface CountedBody {
  stream: ReadableStream<Uint8Array>;
  pulled(): number;
  cancelled(): boolean;
}

function countedBody(chunks: () => Uint8Array | null): CountedBody {
  let pulled = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks();
      if (chunk === null) {
        controller.close();
        return;
      }
      pulled += chunk.byteLength;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  }, {highWaterMark: 0});
  return {stream, pulled: () => pulled, cancelled: () => cancelled};
}

function streamedRequest(body: CountedBody): Request {
  return new Request('https://x/api/v2/availability', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: body.stream, duplex: 'half'} as RequestInit);
}

test('a chunked POST body over 16 KiB is refused after the cap plus one chunk, never read to the end', async () => {
  const chunk = 4096;
  const total = 200 * 1024 * 1024;
  let sent = 0;
  const endless = countedBody(() => {
    if (sent >= total) return null;
    sent += chunk;
    return new Uint8Array(chunk).fill(32);
  });
  const request = streamedRequest(endless);
  assert.equal(request.headers.get('content-length'), null);
  await assert.rejects(readJsonBody(request), (error: unknown) => error instanceof RequestError && error.status === 413 && error.code === 'payload_too_large');
  assert.equal(endless.cancelled(), true);
  assert.ok(endless.pulled() <= MAX_BODY_BYTES + 2 * chunk, `pulled ${endless.pulled()} bytes`);
  const text = new TextEncoder().encode(`"${'x'.repeat(MAX_BODY_BYTES - 2)}"`);
  let offset = 0;
  const exact = countedBody(() => {
    if (offset >= text.byteLength) return null;
    const part = text.subarray(offset, offset + chunk);
    offset += part.byteLength;
    return part;
  });
  assert.equal(await readJsonBody(streamedRequest(exact)), 'x'.repeat(MAX_BODY_BYTES - 2));
  assert.equal(exact.cancelled(), false);
});

test('a body that fails mid-upload is a 400, not an internal error', async () => {
  let calls = 0;
  const broken = new ReadableStream<Uint8Array>({
    pull(controller) {
      calls += 1;
      if (calls === 1) controller.enqueue(new TextEncoder().encode('{"region":'));
      else controller.error(new TypeError('connection reset'));
    },
  });
  const request = new Request('https://x/api/v2/availability', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: broken, duplex: 'half'} as RequestInit);
  await assert.rejects(readJsonBody(request), (error: unknown) => error instanceof RequestError && error.status === 400);
});

test('an aborted body read rejects with the abort reason, cancels the body and never parses the bytes it already has', async () => {
  let pulls = 0;
  let cancels = 0;
  const stalled = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      if (pulls > 1) return new Promise<void>(() => undefined);
      controller.enqueue(new TextEncoder().encode('{"region":"IN","keys":[]}'));
    },
    cancel() {
      cancels += 1;
    },
  }, {highWaterMark: 0});
  const request = new Request('https://x/api/v2/availability', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: stalled, duplex: 'half'} as RequestInit);
  const controller = new AbortController();
  let settled = false;
  const reading = readJsonBody(request, MAX_BODY_BYTES, controller.signal).finally(() => {
    settled = true;
  });
  reading.catch(() => undefined);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pulls, 2);
  const reason = new Error('deadline passed');
  controller.abort(reason);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, true);
  await assert.rejects(reading, (error: unknown) => error === reason);
  assert.equal(cancels, 1);
  const untouched = countedBody(() => new TextEncoder().encode('{}'));
  await assert.rejects(readJsonBody(streamedRequest(untouched), MAX_BODY_BYTES, controller.signal), (error: unknown) => error === reason);
  assert.equal(untouched.pulled(), 0);
});

test('availability and resolve bodies are validated and capped', () => {
  assert.deepEqual(availabilityRequest({region: 'IN', keys: ['movie:603', 'tv:1399']}), {region: 'IN', keys: ['movie:603', 'tv:1399']});
  rejects(() => availabilityRequest({region: 'IN', keys: []}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['movie:603', 'movie:603']}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['imdb:tt0133093']}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['movie:1'], extra: true}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: Array.from({length: 41}, (_, index) => `movie:${index + 1}`)}), 413);
  assert.deepEqual(resolveRequest({imdb: ['tt0133093'], v1: [{id: 8462, title: 'Avengers: Infinity War', year: 2018}]}),
    {imdb: ['tt0133093'], v1: [{id: 8462, title: 'Avengers: Infinity War', year: 2018}]});
  assert.deepEqual(resolveRequest({v1: [{id: 1}]}), {imdb: [], v1: [{id: 1, title: null, year: null}]});
  rejects(() => resolveRequest({imdb: [], v1: []}), 400);
  rejects(() => resolveRequest({imdb: ['tt0133093', 'tt0133093']}), 400);
  rejects(() => resolveRequest({v1: [{id: 1}, {id: 1}]}), 400);
  rejects(() => resolveRequest({imdb: Array.from({length: 21}, (_, index) => `tt${String(index).padStart(7, '0')}`)}), 413);
});
