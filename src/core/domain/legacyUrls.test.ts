import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CATALOG_GENRES, CATALOG_QUALITIES, CATALOG_SORTS} from './catalog';
import {legacyMovieId, legacyMoviesToSearch, showNumberFromDigits} from './legacyUrls';
import {DEFAULT_SEARCH_URL_STATE, searchPath} from './search';

test('v1 /movies parameters map one to one onto the search keys', () => {
  const state = legacyMoviesToSearch({genre: 'action', quality: '2160p', minimum_rating: '7', sort_by: 'like_count', order_by: 'asc'});
  assert.deepEqual(state, {q: '', genre: 'action', quality: '2160p', rating: 7, sort: 'like_count', order: 'asc'});
  assert.equal(searchPath(state), '/search?genre=action&quality=2160p&rating=7&sort=like_count&order=asc');
  const query = legacyMoviesToSearch({query: ' dune ', genre: 'Sci-Fi', focus: '1'});
  assert.equal(searchPath(query), '/search?q=dune&genre=sci-fi');
});

test('every v1 genre, quality and sort survives, and unknown values drop', () => {
  for (const {slug} of CATALOG_GENRES) assert.equal(legacyMoviesToSearch({genre: slug}).genre, slug, slug);
  for (const genre of ['', 'all', 'biography', 'constructor', '__proto__']) assert.equal(legacyMoviesToSearch({genre}).genre, null, genre);
  for (const quality of CATALOG_QUALITIES) assert.equal(legacyMoviesToSearch({quality}).quality, quality, quality);
  for (const quality of ['', 'all', '4k', '3d', 'toString']) assert.equal(legacyMoviesToSearch({quality}).quality, null, quality);
  for (const sort of CATALOG_SORTS) assert.equal(legacyMoviesToSearch({sort_by: sort}).sort, sort, sort);
  for (const sort of ['', 'popular', 'toString']) assert.equal(legacyMoviesToSearch({sort_by: sort}).sort, null, sort);
  assert.equal(legacyMoviesToSearch({order_by: 'asc'}).order, 'asc');
  assert.equal(legacyMoviesToSearch({order_by: 'up'}).order, null);
});

test('minimum ratings keep v1 whole steps from 1 to 9', () => {
  const cases: [string, number | null][] = [['7', 7], ['7.4', 7], ['9', 9], ['9.9', 9], ['10', null], ['0', null], ['abc', null], ['-1', null], ['', null]];
  for (const [input, expected] of cases) assert.equal(legacyMoviesToSearch({minimum_rating: input}).rating, expected, input);
});

test('array parameters use their first value and queries are cleaned', () => {
  assert.equal(legacyMoviesToSearch({query: ['first', 'second']}).q, 'first');
  assert.equal(legacyMoviesToSearch({query: `a\u0000b${'c'.repeat(200)}`}).q.length, 100);
  const emoji = legacyMoviesToSearch({query: `${'a'.repeat(99)}\u{1F600}tail`}).q;
  assert.equal(emoji, `${'a'.repeat(99)}\u{1F600}`);
  assert.doesNotThrow(() => searchPath(legacyMoviesToSearch({query: `${'a'.repeat(99)}\u{1F600}`})));
  assert.deepEqual(legacyMoviesToSearch({}), DEFAULT_SEARCH_URL_STATE);
  assert.equal(searchPath(legacyMoviesToSearch({})), '/search');
});

test('v1 show links carry IMDb digits that become the show number', () => {
  assert.equal(showNumberFromDigits('0069658'), 69658);
  assert.equal(showNumberFromDigits('944947'), 944947);
  assert.equal(showNumberFromDigits('tt12345678'), 12345678);
  for (const value of ['', '0', '0000000', 'abc', '12345678901', 'tt', '94-4947']) assert.equal(showNumberFromDigits(value), null, value);
});

test('v1 movie links carry the YTS id itself', () => {
  assert.equal(legacyMovieId('38698'), 38698);
  for (const value of ['', '0', '01', 'abc', '2147483648', '1.5']) assert.equal(legacyMovieId(value), null, value);
});

test('search paths write only the keys that are set, in a fixed order', () => {
  assert.equal(searchPath({}), '/search');
  assert.equal(searchPath({q: 'the matrix & co'}), '/search?q=the%20matrix%20%26%20co');
  assert.equal(searchPath({order: 'asc', sort: 'year', rating: 5, quality: '1080p.x265', genre: 'war', q: 'x'}), '/search?q=x&genre=war&quality=1080p.x265&rating=5&sort=year&order=asc');
});
