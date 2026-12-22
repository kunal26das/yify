import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {CACHE_POLICIES} from '@/server/http/cachePolicy';
import type {LogCapture} from '@/server/testing/capture';
import {apiLines, captureLogs} from '@/server/testing/capture';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Override, Upstreams} from '@/server/testing/upstreams';
import {get, readJson, tmdbFixtures, stubUpstreams} from '@/server/testing/upstreams';
import {personRoute} from './person';
import {seasonRoute} from './season';
import {titleRoute} from './title';

const HOUR = 60 * 60 * 1000;
const MOVIE_603 = '/movie/603?append_to_response=videos%2Ccredits%2Crelease_dates%2Crecommendations%2Cexternal_ids%2Cwatch%2Fproviders&language=en-US';

let clock: FakeClock;
let logs: LogCapture;
let upstreams: Upstreams | null = null;

function upstream(override?: Override): Upstreams {
  upstreams = stubUpstreams(override);
  return upstreams;
}

beforeEach(() => {
  clock = installFakeClock();
  logs = captureLogs();
});

afterEach(() => {
  upstreams?.restore();
  upstreams = null;
  logs.restore();
  clock.restore();
});

function movie(id: string, region = 'IN'): Promise<Response> {
  return titleRoute(get(`/api/v2/title/movie/${id}?region=${region}`), {type: 'movie', id});
}

async function fixtureJson(path: string): Promise<Record<string, unknown>> {
  return await (await tmdbFixtures(new Request(`https://api.themoviedb.org/3${path}&api_key=x`))).json() as Record<string, unknown>;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
}

test('a movie projects the recorded TMDB response with caps, slug, trailer, certification and region availability', async () => {
  const calls = upstream();
  const response = await movie('603');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
  const {v, title} = await readJson(response) as {v: number; title: Record<string, any>};
  assert.equal(v, 2);
  assert.equal(title.key, 'movie:603');
  assert.equal(title.slug, 'the-matrix');
  assert.equal(title.imdbId, 'tt0133093');
  assert.equal(title.certification, 'A');
  assert.equal(title.cast.length, 20);
  assert.ok(title.crew.length <= 10);
  assert.equal(title.recommendations.length, 12);
  assert.ok(title.videos.length <= 8);
  assert.equal(title.trailer.type, 'Trailer');
  assert.equal(title.trailer.official, true);
  assert.match(title.trailer.key, /^[A-Za-z0-9_-]{11}$/);
  assert.equal(title.videos[0].key, title.trailer.key);
  assert.equal(title.availability.region, 'IN');
  assert.equal(title.availability.attribution, 'JustWatch');
  assert.match(title.availability.link, /locale=IN$/);
  assert.ok(title.availability.offers.stream.length > 0);
  assert.ok(title.overview.length <= 5000);
  assert.deepEqual(calls.paths('api.themoviedb.org'), [MOVIE_603]);
  const again = await movie('603', 'US');
  assert.equal(again.headers.get('x-yify-source'), 'memory');
  assert.equal((await readJson(again) as {title: {certification: string; availability: {region: string}}}).title.certification, 'R');
  assert.equal(calls.paths('api.themoviedb.org').length, 1);
});

test('the certification falls back to the US rating when the region has none', async () => {
  upstream();
  const {title} = await readJson(await movie('603', 'AQ')) as {title: {certification: string; availability: {region: string}}};
  assert.equal(title.certification, 'R');
  assert.equal(title.availability.region, 'AQ');
});

test('a title request without a region gets the US certification and no regional availability', async () => {
  const calls = upstream();
  const response = await titleRoute(get('/api/v2/title/movie/603'), {type: 'movie', id: '603'});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  const {title} = await readJson(response) as {title: {key: string; certification: string; availability: Record<string, unknown>}};
  assert.equal(title.key, 'movie:603');
  assert.equal(title.certification, 'R');
  assert.deepEqual(title.availability, {region: '', offers: {stream: [], free: [], ads: [], rent: [], buy: []}, link: null, attribution: 'JustWatch'});
  assert.deepEqual(calls.paths('api.themoviedb.org'), [MOVIE_603]);
  assert.equal((await titleRoute(get('/api/v2/title/movie/603?region=in'), {type: 'movie', id: '603'})).status, 400);
});

test('a TV title uses aggregate credits, content ratings and seasons', async () => {
  upstream();
  const response = await titleRoute(get('/api/v2/title/tv/1399?region=IN'), {type: 'tv', id: '1399'});
  const {title} = await readJson(response) as {title: Record<string, any>};
  assert.equal(title.key, 'tv:1399');
  assert.equal(title.slug, 'game-of-thrones');
  assert.equal(title.certification, 'A');
  assert.equal(title.cast[0].name, 'Peter Dinklage');
  assert.ok(title.cast[0].episodeCount > 1);
  assert.ok(title.seasons.length > 0);
  assert.equal(title.imdbId, 'tt0944947');
});

test('unknown and adult titles answer 404 with the not_found envelope and its cache policy', async () => {
  const adult = await fixtureJson(MOVIE_603);
  upstream((request, url) => url.pathname === '/3/movie/603' ? json({...adult, adult: true}) : null);
  for (const response of [await movie('999999999'), await movie('603')]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
    assert.equal(response.headers.get('retry-after'), null);
    assert.deepEqual(await response.json(), {error: {code: 'not_found', message: 'The title was not found.'}});
  }
});

test('a title without a trailer in English asks TMDB for original-language videos', async () => {
  const raw = await fixtureJson(MOVIE_603);
  const calls = upstream((request, url) => {
    if (url.pathname === '/3/movie/603') {
      return json({...raw, original_language: 'ja', videos: {results: []}});
    }
    if (url.pathname === '/3/movie/603/videos' && url.searchParams.get('language') === 'ja') {
      return json({id: 603, results: [{iso_639_1: 'ja', site: 'YouTube', key: 'AAAAAAAAAAA', type: 'Trailer', official: true, name: '予告編', published_at: '2020-01-01T00:00:00.000Z'}]});
    }
    return null;
  });
  const {title} = await readJson(await movie('603')) as {title: {trailer: {key: string; language: string}}};
  assert.equal(title.trailer.key, 'AAAAAAAAAAA');
  assert.equal(title.trailer.language, 'ja');
  assert.deepEqual(calls.paths('api.themoviedb.org'), [MOVIE_603, '/movie/603/videos?language=ja']);
});

test('a failed original-language videos call keeps a truthful source and only shortens the cache to lastGood', async () => {
  const raw = await fixtureJson(MOVIE_603);
  const calls = upstream((request, url) => {
    if (url.pathname === '/3/movie/603') return json({...raw, original_language: 'ja', videos: {results: []}});
    if (url.pathname === '/3/movie/603/videos') return json({}, 500);
    return null;
  });
  const response = await movie('603');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-yify-source'), 'upstream');
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.equal((await readJson(response) as {title: {trailer: unknown}}).title.trailer, null);
  assert.deepEqual(calls.paths('api.themoviedb.org'), [MOVIE_603, '/movie/603/videos?language=ja']);
  upstreams?.restore();
  const missing = upstream((request, url) => {
    if (url.pathname === '/3/movie/603') return json({...raw, original_language: 'ja', videos: {results: []}});
    if (url.pathname === '/3/movie/603/videos') return json({success: false, status_code: 34}, 404);
    return null;
  });
  const settled = await movie('603');
  assert.equal(settled.headers.get('x-yify-source'), 'upstream');
  assert.equal(settled.headers.get('cache-control'), CACHE_POLICIES.detail);
  assert.equal(missing.paths('api.themoviedb.org').length, 2);
});

test('upstream failures map to the error envelope with Retry-After and no-store per status', async () => {
  const cases: {upstream: () => Response | never; status: number; code: string; retryAfter: string}[] = [
    {upstream: () => json({status_code: 25}, 429, {'Retry-After': '7'}), status: 503, code: 'upstream_rate_limited', retryAfter: '7'},
    {upstream: () => json({status_code: 25}, 429, {'Retry-After': '600'}), status: 503, code: 'upstream_rate_limited', retryAfter: '60'},
    {upstream: () => json({}, 500), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
    {upstream: () => json({success: false, status_code: 7}, 401), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
    {upstream: () => new Response('not json', {status: 200}), status: 502, code: 'upstream_unavailable', retryAfter: '30'},
  ];
  for (const [index, item] of cases.entries()) {
    upstreams?.restore();
    upstream(() => item.upstream());
    const response = await movie(String(1000 + index));
    assert.equal(response.status, item.status, item.code);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('retry-after'), item.retryAfter);
    const body = await response.json() as {error: {code: string; retryAfterSeconds: number}};
    assert.equal(body.error.code, item.code);
    assert.equal(String(body.error.retryAfterSeconds), item.retryAfter);
  }
  assert.ok(logs.lines.some((line) => line.alert === 'tmdb_auth'));
});

test('an upstream that never answers times out as 504 with Retry-After 10', async () => {
  upstream((request) => new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), {once: true})));
  const pending = movie('603');
  await clock.advance(8000);
  const response = await pending;
  assert.equal(response.status, 504);
  assert.equal(response.headers.get('retry-after'), '10');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json() as {error: {code: string}}).error.code, 'upstream_timeout');
});

test('after one success a failing TMDB serves last-good with the lastGood policy; without one it answers 502', async () => {
  let failing = false;
  upstream(() => failing ? json({}, 500) : null);
  assert.equal((await movie('603')).status, 200);
  failing = true;
  await clock.advance(6 * HOUR + 1);
  const stale = await movie('603');
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('x-yify-source'), 'last-good');
  assert.equal(stale.headers.get('cache-control'), CACHE_POLICIES.lastGood);
  assert.equal((await readJson(stale) as {title: {key: string}}).title.key, 'movie:603');
  const cold = await movie('299536');
  assert.equal(cold.status, 502);
  assert.equal(cold.headers.get('retry-after'), '30');
  assert.equal(cold.headers.get('cache-control'), 'no-store');
  const lines = apiLines(logs);
  assert.equal(lines.at(-2)?.source, 'last-good');
  assert.deepEqual(lines.at(-1)?.upstream, [{host: 'tmdb', status: 500, ms: 0}]);
});

test('a season keeps episode fields, caps overviews and is only served for TV', async () => {
  const calls = upstream();
  const response = await seasonRoute(get('/api/v2/title/tv/1399/season/1'), {type: 'tv', id: '1399', season: '1'});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.detail);
  const {season} = await readJson(response) as {season: {key: string; episodes: Record<string, unknown>[]}};
  assert.equal(season.key, 'tv:1399');
  assert.equal(season.episodes.length, 10);
  assert.equal(season.episodes[0].name, 'Winter Is Coming');
  assert.ok(season.episodes.every((episode) => String(episode.overview).length <= 1000 && !('crew' in episode) && !('guest_stars' in episode)));
  const movieSeason = await seasonRoute(get('/api/v2/title/movie/603/season/1'), {type: 'movie', id: '603', season: '1'});
  assert.equal(movieSeason.status, 404);
  assert.equal((await seasonRoute(get('/api/v2/title/tv/1399/season/99'), {type: 'tv', id: '1399', season: '99'})).status, 404);
  assert.deepEqual(calls.paths('api.themoviedb.org'), ['/tv/1399/season/1?language=en-US', '/tv/1399/season/99?language=en-US']);
});

test('a person merges credits, caps them at 200 and picks eight known-for titles', async () => {
  upstream();
  const response = await personRoute(get('/api/v2/person/6384'), {id: '6384'});
  assert.equal(response.headers.get('cache-control'), CACHE_POLICIES.person);
  const {person} = await readJson(response) as {person: {slug: string; credits: {title: {key: string; year: number | null}}[]; knownFor: unknown[]; biography: string}};
  assert.equal(person.slug, 'keanu-reeves');
  assert.equal(person.credits.length, 200);
  assert.equal(new Set(person.credits.map((credit) => credit.title.key)).size, 200);
  assert.equal(person.knownFor.length, 8);
  assert.ok(person.biography.length <= 5000);
  const years = person.credits.map((credit) => credit.title.year).filter((year): year is number => year !== null);
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
});

test('invalid parameters answer 400 with the invalid_request envelope and its cache policy', async () => {
  const calls = upstream();
  for (const response of [
    await titleRoute(get('/api/v2/title/movie/abc?region=IN'), {type: 'movie', id: 'abc'}),
    await titleRoute(get('/api/v2/title/film/603?region=IN'), {type: 'film', id: '603'}),
    await titleRoute(get('/api/v2/title/movie/603?region=in'), {type: 'movie', id: '603'}),
    await titleRoute(get('/api/v2/title/movie/603?region=IN&extra=1'), {type: 'movie', id: '603'}),
  ]) {
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=3600');
    assert.equal((await response.json() as {error: {code: string}}).error.code, 'invalid_request');
  }
  assert.equal(calls.urls.length, 0);
});
