import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {SearchUrlState} from '@/core/domain/search';
import {DEFAULT_SEARCH_URL_STATE, searchPath} from '@/core/domain/search';
import {normalizeSearchUrlState, SEARCH_URL_KEYS, searchUrlCodec} from './searchUrl';

const BROWSE: SearchUrlState = {q: '', genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'};

test('the codec owns exactly the six /search params named after v1 filters', () => {
  assert.deepEqual([...searchUrlCodec.keys], ['q', 'genre', 'quality', 'rating', 'sort', 'order']);
  assert.equal(searchUrlCodec.keys, SEARCH_URL_KEYS);
});

test('empty and unknown params parse to the defaults', () => {
  assert.deepEqual(searchUrlCodec.parse({}), DEFAULT_SEARCH_URL_STATE);
  assert.deepEqual(searchUrlCodec.parse({page: '2', query: 'dune', type: 'tv', genres: '18', minimum_rating: '7'}), DEFAULT_SEARCH_URL_STATE);
});

test('valid params parse to their state', () => {
  assert.deepEqual(searchUrlCodec.parse({q: 'dune', genre: 'action', quality: '2160p', rating: '7', sort: 'like_count', order: 'asc'}), {...BROWSE, q: 'dune'});
  assert.deepEqual(searchUrlCodec.parse({genre: 'sci-fi', quality: '1080p.x265'}), {...DEFAULT_SEARCH_URL_STATE, genre: 'sci-fi', quality: '1080p.x265'});
});

test('invalid values parse to defaults and parse never throws', () => {
  const cases: [Record<string, string>, Partial<SearchUrlState>][] = [
    [{genre: 'anime'}, {genre: null}],
    [{genre: 'Action'}, {genre: null}],
    [{genre: 'toString'}, {genre: null}],
    [{quality: '4k'}, {quality: null}],
    [{quality: '3d'}, {quality: null}],
    [{rating: '0'}, {rating: null}],
    [{rating: '10'}, {rating: null}],
    [{rating: '7.5'}, {rating: null}],
    [{rating: '07'}, {rating: null}],
    [{rating: '9'}, {rating: 9}],
    [{sort: 'popular'}, {sort: null}],
    [{sort: 'seeds'}, {sort: 'seeds'}],
    [{order: 'up'}, {order: null}],
  ];
  for (const [params, expected] of cases) {
    assert.deepEqual(searchUrlCodec.parse(params), {...DEFAULT_SEARCH_URL_STATE, ...expected}, JSON.stringify(params));
  }
  assert.doesNotThrow(() => searchUrlCodec.parse({q: '%E0%A4%A', genre: undefined, sort: null as unknown as string}));
});

test('repeated params use the first value', () => {
  const parsed = searchUrlCodec.parse({q: ['first', 'second'], genre: ['drama', 'action'], rating: ['8', '2']});
  assert.deepEqual([parsed.q, parsed.genre, parsed.rating], ['first', 'drama', 8]);
});

test('queries keep their spacing but lose control characters, broken surrogates and anything past 100 characters', () => {
  assert.equal(searchUrlCodec.parse({q: '  dune part two '}).q, '  dune part two ');
  assert.equal(searchUrlCodec.parse({q: 'du\u0000ne\u007f\n'}).q, 'dune');
  assert.equal(searchUrlCodec.parse({q: 'a\uD800b\uDC00c'}).q, 'abc');
  const long = searchUrlCodec.parse({q: `${'a'.repeat(99)}\u{1F600}tail`}).q;
  assert.equal(long, `${'a'.repeat(99)}\u{1F600}`);
  assert.doesNotThrow(() => searchUrlCodec.serialize({...DEFAULT_SEARCH_URL_STATE, q: `x\uD800`}));
});

test('serialize writes every codec key and leaves defaults undefined', () => {
  const serialized = searchUrlCodec.serialize(DEFAULT_SEARCH_URL_STATE);
  assert.deepEqual(Object.keys(serialized), [...SEARCH_URL_KEYS]);
  assert.ok(Object.values(serialized).every((value) => value === undefined));
  assert.deepEqual(searchUrlCodec.serialize({...BROWSE, q: 'the matrix & co'}), {
    q: 'the matrix & co', genre: 'action', quality: '2160p', rating: '7', sort: 'like_count', order: 'asc',
  });
});

test('serialize uses the one domain serializer for /search', () => {
  for (const state of [DEFAULT_SEARCH_URL_STATE, BROWSE, {...DEFAULT_SEARCH_URL_STATE, q: 'amélie, 100% / ? #1'}]) {
    const serialized = searchUrlCodec.serialize(state);
    const query = Object.entries(serialized)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%2C/gi, ',')}`)
      .join('&');
    assert.equal(query ? `/search?${query}` : '/search', searchPath(state));
  }
  assert.equal(searchPath(BROWSE), '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc');
});

test('parse and serialize round-trip every normalized state', () => {
  const states: SearchUrlState[] = [
    DEFAULT_SEARCH_URL_STATE,
    BROWSE,
    {...DEFAULT_SEARCH_URL_STATE, q: 'Ψ & ✓, 50% off?'},
    {...DEFAULT_SEARCH_URL_STATE, q: 'tt10838180', quality: '3D', order: 'desc'},
  ];
  for (const state of states) {
    const params = Object.fromEntries(Object.entries(searchUrlCodec.serialize(state)).filter(([, value]) => value !== undefined));
    assert.deepEqual(searchUrlCodec.parse(params), state, JSON.stringify(state));
  }
});

test('serialize normalizes a state before writing it', () => {
  assert.deepEqual(searchUrlCodec.serialize({...DEFAULT_SEARCH_URL_STATE, rating: 12, genre: 'nope' as never}), searchUrlCodec.serialize(DEFAULT_SEARCH_URL_STATE));
  assert.deepEqual(normalizeSearchUrlState({q: 'dune'}), {...DEFAULT_SEARCH_URL_STATE, q: 'dune'});
  assert.deepEqual(normalizeSearchUrlState({genre: 'drama', quality: 2160, rating: 3.5, sort: 'year'}), {...DEFAULT_SEARCH_URL_STATE, genre: 'drama', sort: 'year'});
});
