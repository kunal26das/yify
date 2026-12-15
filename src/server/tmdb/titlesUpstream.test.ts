import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {Upstreams} from '@/server/testing/upstreams';
import {stubUpstreams} from '@/server/testing/upstreams';
import {DISCOVER_PAGE_SIZE, discover, getMovie, getPerson, getTv, popularPeople} from './titles';

const signal = new AbortController().signal;

let clock: FakeClock;
let upstreams: Upstreams;

beforeEach(() => {
  clock = installFakeClock();
  upstreams = stubUpstreams();
});

afterEach(() => {
  upstreams.restore();
  clock.restore();
});

test('the SSR title helpers project the recorded TMDB responses and answer null for unknown ids', async () => {
  const movie = await getMovie(603, 'US', signal);
  assert.equal(movie?.slug, 'the-matrix');
  assert.equal(movie?.availability.region, 'US');
  assert.ok((movie?.availability.offers.stream.length ?? 0) > 0);
  const tv = await getTv(1399, null, signal);
  assert.equal(tv?.slug, 'game-of-thrones');
  assert.equal(tv?.availability.region, '');
  assert.equal((await getPerson(6384, signal))?.slug, 'keanu-reeves');
  assert.equal(await getTv(603, 'US', signal), null);
  assert.equal(await getPerson(1, signal), null);
});

test('discover and popular people page through TMDB for the sitemaps', async () => {
  const movies = await discover('movie', 1, signal);
  assert.equal(movies.page, 1);
  assert.ok(movies.results.length > 0 && movies.results.length <= DISCOVER_PAGE_SIZE);
  assert.ok(movies.results.every((item) => item.type === 'movie'));
  assert.ok((await discover('tv', 1, signal)).results.every((item) => item.type === 'tv'));
  const people = await popularPeople(1, signal);
  assert.equal(people.page, 1);
  assert.ok(people.results.length >= 15);
  assert.ok(people.results.every((person) => person.key.startsWith('person:') && person.slug.length > 0));
  assert.deepEqual(upstreams.paths('api.themoviedb.org'), [
    '/discover/movie?include_adult=false&language=en-US&page=1&sort_by=popularity.desc',
    '/discover/tv?include_adult=false&language=en-US&page=1&sort_by=popularity.desc',
    '/person/popular?language=en-US&page=1',
  ]);
});
