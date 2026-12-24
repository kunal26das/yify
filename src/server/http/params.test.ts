import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_FACTS_IDS, MAX_FIND_IDS} from '@/core/domain/api';
import {MAX_TITLE_ID} from '@/core/domain/keys';
import {
  availabilityRequest,
  catalogQueryParams,
  idParam,
  imageFileParam,
  imageSizeParam,
  imdbIdParam,
  imdbIdsParam,
  MAX_BODY_BYTES,
  minimumRatingParam,
  pageParam,
  queryParams,
  readJsonBody,
  regionParam,
  RequestError,
  searchQueryParam,
  seasonParam,
  titleIdsParam,
} from './params';

function rejects(work: () => unknown, status: number): void {
  assert.throws(work, (error: unknown) => error instanceof RequestError && error.status === status);
}

test('unknown and duplicated query parameters are rejected', () => {
  assert.deepEqual(queryParams(new URL('https://x/api/v2/providers?region=IN'), ['region']), {region: 'IN'});
  assert.deepEqual(queryParams(new URL('https://x/api/v2/home'), []), {});
  rejects(() => queryParams(new URL('https://x/api/v2/home?region=IN'), []), 400);
  rejects(() => queryParams(new URL('https://x/api/v2/providers?region=IN&debug=1'), ['region']), 400);
  rejects(() => queryParams(new URL('https://x/api/v2/providers?region=IN&region=US'), ['region']), 400);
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
  assert.equal(minimumRatingParam(undefined), 0);
  assert.equal(minimumRatingParam('7'), 7);
  for (const value of ['7.5', '10', '-1', 'x']) rejects(() => minimumRatingParam(value), 400);
  assert.equal(imdbIdParam('tt0133093'), 'tt0133093');
  rejects(() => imdbIdParam('tt12'), 400);
  assert.equal(imageSizeParam('w342'), 'w342');
  rejects(() => imageSizeParam('original'), 400);
  assert.equal(imageFileParam('abcdef.jpg'), 'abcdef.jpg');
  rejects(() => imageFileParam('logo.svg'), 400);
});

test('an IMDb id list takes 1 to MAX_FIND_IDS distinct ids in sorted order, so every set has one URL', () => {
  assert.deepEqual(imdbIdsParam('tt0133093'), ['tt0133093']);
  assert.deepEqual(imdbIdsParam('tt0133093,tt0944947,tt10838180'), ['tt0133093', 'tt0944947', 'tt10838180']);
  const widest = Array.from({length: MAX_FIND_IDS}, (_, index) => `tt${String(1_000_000_000 + index)}`);
  assert.deepEqual(imdbIdsParam(widest.join(',')), widest);
  const most = Array.from({length: MAX_FIND_IDS + 1}, (_, index) => `tt${String(1_000_000 + index)}`);
  for (const value of [undefined, '', most.join(','), `${widest.join(',')},`, 'tt0944947,tt0133093', 'tt0133093,tt0133093', 'tt0133093,', ',tt0133093',
    'tt0133093,,tt0944947', 'tt0133093,nm0000206', 'tt12', 'tt0133093;tt0944947', 'tt0133093, tt0944947', 'TT0133093', 'x'.repeat(10_000)]) {
    assert.throws(() => imdbIdsParam(value), (error: unknown) => error instanceof RequestError && error.status === 400 && error.code === 'invalid_request', String(value).slice(0, 60));
  }
});

test('a movie id list takes 1 to MAX_FACTS_IDS distinct ids in ascending numeric order, so every set has one URL', () => {
  assert.deepEqual(titleIdsParam('38698'), [38698]);
  assert.deepEqual(titleIdsParam('9,23,38698,100001'), [9, 23, 38698, 100001]);
  const widest = Array.from({length: MAX_FACTS_IDS}, (_, index) => MAX_TITLE_ID - MAX_FACTS_IDS + 1 + index);
  assert.deepEqual(titleIdsParam(widest.join(',')), widest);
  const most = Array.from({length: MAX_FACTS_IDS + 1}, (_, index) => 1 + index);
  for (const value of [undefined, '', most.join(','), `${widest.join(',')},`, '38698,23', '23,23', '23,', ',23', '23,,24', '0', '023', '-1', '1.5', '1e3',
    String(MAX_TITLE_ID + 1), '99999999999', 'tt0133093', 'movie:23', '23;24', '23, 24', 'x'.repeat(10_000)]) {
    assert.throws(() => titleIdsParam(value), (error: unknown) => error instanceof RequestError && error.status === 400 && error.code === 'invalid_request', String(value).slice(0, 60));
  }
});

test('ids outside 1 to MAX_TITLE_ID are refused as an invalid title id', () => {
  assert.equal(idParam(String(MAX_TITLE_ID)), MAX_TITLE_ID);
  for (const value of ['0', String(MAX_TITLE_ID + 1)]) {
    assert.throws(() => idParam(value), (error: unknown) => error instanceof RequestError && error.code === 'invalid_request' && error.message === 'Invalid title id.');
  }
});

test('catalog queries take the v1 filters and default to newest first', () => {
  const parsed = catalogQueryParams(new URL('https://x/api/v2/discover?genre=action&quality=2160p&rating=7&sort=like_count&order=asc&page=2'));
  assert.deepEqual(parsed.query, {genre: 'action', quality: '2160p', minimumRating: 7, sort: 'like_count', order: 'asc', page: 2});
  assert.deepEqual(catalogQueryParams(new URL('https://x/api/v2/discover')).query, {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc', page: 1});
  assert.deepEqual(catalogQueryParams(new URL('https://x/api/v2/search?q=matrix'), ['q']).params, {q: 'matrix'});
  for (const query of ['genre=anime', 'genre=Action', 'quality=4k', 'rating=7.5', 'sort=popularity', 'order=up', 'page=0', 'type=movie', 'region=US', 'genres=28', 'year_from=1990']) {
    rejects(() => catalogQueryParams(new URL(`https://x/api/v2/discover?${query}`)), 400);
  }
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

test('availability bodies are validated and capped', () => {
  assert.deepEqual(availabilityRequest({region: 'IN', keys: ['movie:38698', 'tv:944947']}), {region: 'IN', keys: ['movie:38698', 'tv:944947']});
  rejects(() => availabilityRequest({region: 'IN', keys: []}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['movie:38698', 'movie:38698']}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['imdb:tt0133093']}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: ['movie:1'], extra: true}), 400);
  rejects(() => availabilityRequest({region: 'IN', keys: Array.from({length: 41}, (_, index) => `movie:${index + 1}`)}), 413);
});
