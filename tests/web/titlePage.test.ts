import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {UpstreamError} from '@/server/tmdb/client';
import {loadForDocument, parseIdParam} from '@/server/seo/page';
import {personLoader} from '@/server/seo/personPage';
import {ENFORCED_CSP} from '@/server/seo/securityHeaders';
import {titleLoader, titleMetadata} from '@/server/seo/titlePage';

const DEPLOYMENT = 'https://yify-v2-abc123.expo.app';

function documentRequest(path: string, signal?: AbortSignal): Request {
  return new Request(`${DEPLOYMENT}${path}`, {headers: {accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'}, signal});
}

function loaderRequest(path: string, signal?: AbortSignal): Request {
  return new Request(`${DEPLOYMENT}/_expo/loaders${path}`, {headers: {accept: 'application/json'}, signal});
}

async function thrown(promise: Promise<unknown>): Promise<Response> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
  assert.fail('expected a thrown Response');
}

test('loader-data requests answer null with no-store at once, without a TMDB call', async () => {
  const aborted = AbortSignal.abort();
  for (const [type, id] of [['movie', '603'], ['movie', '999999999'], ['tv', 'not-an-id'], ['movie', '603-the-matrix']] as const) {
    const result = await titleLoader(type, loaderRequest(`/title/${type}/${id}`, aborted), {id});
    assert.ok(result instanceof Response);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(await result.json(), null);
  }
  const person = await personLoader(loaderRequest('/person/6384', aborted), {id: '6384'});
  assert.ok(person instanceof Response);
  assert.equal(await person.json(), null);
  await assert.rejects(titleLoader('movie', documentRequest('/title/movie/603-the-matrix', aborted), {id: '603-the-matrix'}), {name: 'AbortError'});
});

test('a document request with a missing or stale slug gets a relative 301 to the canonical path', async () => {
  for (const [type, id, location] of [
    ['movie', '603', '/title/movie/603-the-matrix'],
    ['movie', '603-matrix', '/title/movie/603-the-matrix'],
    ['movie', '0603-the-matrix', '/title/movie/603-the-matrix'],
    ['movie', '603-', '/title/movie/603-the-matrix'],
    ['tv', '1399', '/title/tv/1399-game-of-thrones'],
  ] as const) {
    const response = await thrown(titleLoader(type, documentRequest(`/title/${type}/${id}`), {id}));
    assert.equal(response.status, 301, id);
    assert.equal(response.headers.get('location'), location);
    assert.ok(response.headers.get('location')?.startsWith('/'));
    assert.match(response.headers.get('cache-control') ?? '', /^public, max-age=\d+/);
  }
  const kept = await thrown(titleLoader('movie', documentRequest('/title/movie/603?utm_source=share'), {id: '603'}));
  assert.equal(kept.headers.get('location'), '/title/movie/603-the-matrix?utm_source=share');
  const person = await thrown(personLoader(documentRequest('/person/6384'), {id: '6384'}));
  assert.equal(person.status, 301);
  assert.equal(person.headers.get('location'), '/person/6384-keanu-reeves');
  const metadata = await thrown(titleMetadata('movie', documentRequest('/title/movie/603'), {id: '603'}));
  assert.equal(metadata.status, 301);
});

test('unknown ids and malformed params answer the static 404 page with its own security headers', async () => {
  for (const id of ['999999999', '2147483647', '2147483648-too-big', '12345678901', '0', 'abc', '603-The-Matrix', '603_the_matrix', '-603', '']) {
    const response = await thrown(titleLoader('movie', documentRequest(`/title/movie/${id}`), {id}));
    assert.equal(response.status, 404, id);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'public, max-age=300, s-maxage=3600');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('content-security-policy'), ENFORCED_CSP);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const html = await response.text();
    assert.match(html, new RegExp(`<title>Not found · ${APP_NAME}</title>`));
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<a href="\/">/);
    assert.doesNotMatch(html, /<script/);
  }
  const tv = await thrown(titleLoader('tv', documentRequest('/title/tv/603'), {id: '603'}));
  assert.equal(tv.status, 404);
  const person = await thrown(personLoader(documentRequest('/person/1'), {id: '1'}));
  assert.equal(person.status, 404);
  assert.match(await person.text(), /We couldn&#39;t find this person/);
});

test('the canonical document loads the title and its JSON-LD for the twin', async () => {
  const movie = await titleLoader('movie', documentRequest('/title/movie/603-the-matrix'), {id: '603-the-matrix'});
  assert.ok(!(movie instanceof Response));
  assert.equal(movie.title.key, 'movie:603');
  assert.equal(movie.title.availability.offers.stream.length, 0);
  assert.equal(JSON.parse(movie.jsonLd)['@type'], 'Movie');
  const tv = await titleLoader('tv', documentRequest('/title/tv/1399-game-of-thrones'), {id: '1399-game-of-thrones'});
  assert.ok(!(tv instanceof Response));
  assert.equal(JSON.parse(tv.jsonLd)['@type'], 'TVSeries');
  const person = await personLoader(documentRequest('/person/6384-keanu-reeves'), {id: '6384-keanu-reeves'});
  assert.ok(!(person instanceof Response));
  assert.equal(person.person.key, 'person:6384');
  assert.equal(JSON.parse(person.jsonLd)['@type'], 'Person');
});

test('route ids accept 1 to MAX_TMDB_ID with up to ten digits', () => {
  assert.deepEqual(parseIdParam({id: '603-the-matrix'}), {id: 603, raw: '603-the-matrix'});
  assert.deepEqual(parseIdParam({id: '2147483647'}), {id: 2147483647, raw: '2147483647'});
  assert.equal(parseIdParam({id: '2147483648'}), null);
  assert.equal(parseIdParam({id: '0'}), null);
  assert.equal(parseIdParam({id: ['603', 'x']}), null);
  assert.equal(parseIdParam({}), null);
});

test('an upstream outage on a document answers an uncached 503, while a TMDB 404 becomes the 404 page', async () => {
  const request = documentRequest('/title/movie/603-the-matrix');
  const outage = await thrown(loadForDocument(request, async () => {
    throw new UpstreamError('unavailable', 503, null);
  }));
  assert.equal(outage.status, 503);
  assert.equal(outage.headers.get('cache-control'), 'no-store');
  assert.equal(outage.headers.get('retry-after'), '30');
  assert.match(await outage.text(), /href="\/title\/movie\/603-the-matrix"/);
  assert.equal(await loadForDocument(request, async () => {
    throw new UpstreamError('not_found', 404, null);
  }), null);
  await assert.rejects(loadForDocument(request, async () => {
    throw new TypeError('bug');
  }), TypeError);
});
