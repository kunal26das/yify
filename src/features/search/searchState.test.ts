import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {SearchUrlState} from '@/core/domain/search';
import {DEFAULT_SEARCH_URL_STATE} from '@/core/domain/search';
import type {Genre} from '@/core/domain/title';
import {
  activeFilterCount,
  customYearRange,
  discoverParamsFor,
  genreLabel,
  parseYearInput,
  ratingLabel,
  searchMode,
  typeChipValue,
  withServices,
  withType,
  withYears,
  yearLabel,
} from './searchState';

function state(partial: Partial<SearchUrlState> = {}): SearchUrlState {
  return {...DEFAULT_SEARCH_URL_STATE, ...partial};
}

const GENRES: Genre[] = [
  {id: 878, name: 'Science Fiction', types: ['movie']},
  {id: 18, name: 'Drama', types: ['movie', 'tv']},
  {id: 10765, name: 'Sci-Fi & Fantasy', types: ['tv']},
];

test('mode follows the URL: a query searches, a type or filter browses, otherwise start', () => {
  assert.equal(searchMode(state()), 'start');
  assert.equal(searchMode(state({q: '   '})), 'start');
  assert.equal(searchMode(state({q: 'd'})), 'search');
  assert.equal(searchMode(state({q: 'dune', type: 'movie', genres: [878]})), 'search');
  assert.equal(searchMode(state({type: 'movie'})), 'browse');
  assert.equal(searchMode(state({type: 'tv'})), 'browse');
  assert.equal(searchMode(state({ratingMin: 7})), 'browse');
  assert.equal(searchMode(state({sort: 'rating'})), 'start');
  assert.equal(searchMode(state({type: 'person'})), 'start');
  assert.equal(searchMode(state({type: 'person', genres: [878]})), 'start');
});

test('active filters count genre, year, rating, services and language once each', () => {
  assert.equal(activeFilterCount(state()), 0);
  assert.equal(activeFilterCount(state({sort: 'rating', type: 'tv'})), 0);
  assert.equal(activeFilterCount(state({genres: [878, 18], yearTo: 1979})), 2);
  assert.equal(activeFilterCount(state({genres: [878], yearFrom: 1990, yearTo: 1999, ratingMin: 7, providers: [8], monetization: ['stream'], language: 'fr'})), 5);
});

test('switching to People keeps only the query and reports whether filters were cleared', () => {
  assert.deepEqual(withType(state({type: 'movie', genres: [878], sort: 'rating'}), 'person'), {state: state({type: 'person'}), clearedFilters: true});
  assert.deepEqual(withType(state({q: 'keanu', type: 'tv', sort: 'release'}), 'person'), {state: state({q: 'keanu', type: 'person'}), clearedFilters: false});
  assert.deepEqual(withType(state({q: 'dune', ratingMin: 7}), 'person').clearedFilters, true);
});

test('All writes only the type, so browse keeps its filters, and every type keeps only the genres it supports', () => {
  const browsing = state({type: 'movie', genres: [878], ratingMin: 7, sort: 'rating'});
  assert.deepEqual(withType(browsing, 'all', GENRES), {state: state({genres: [878], ratingMin: 7, sort: 'rating'}), clearedFilters: false});
  assert.equal(searchMode(withType(browsing, 'all', GENRES).state), 'browse');
  assert.deepEqual(withType(state({type: 'tv', genres: [10765, 18], yearTo: 1979}), 'all', GENRES).state, state({genres: [18], yearTo: 1979}));
  assert.deepEqual(withType(state({type: 'tv'}), 'all', GENRES).state, state());
  assert.equal(searchMode(withType(state({type: 'tv', genres: [10765]}), 'all', GENRES).state), 'start');
  assert.deepEqual(withType(state({q: 'dune', type: 'movie'}), 'all').state, state({q: 'dune'}));
  assert.deepEqual(withType(state({q: 'dune', type: 'tv', genres: [10765, 18]}), 'all', GENRES).state, state({q: 'dune', genres: [18]}));
  assert.deepEqual(withType(state({type: 'movie', genres: [878, 18]}), 'tv', GENRES).state.genres, [18]);
  assert.deepEqual(withType(state({type: 'tv', genres: [10765]}), 'movie', GENRES).state.genres, []);
  assert.deepEqual(withType(state({type: 'movie', genres: [878]}), 'tv').state.genres, [878]);
});

test('years: presets, open ranges, reversed ranges and custom input', () => {
  assert.equal(yearLabel(null, null), null);
  assert.equal(yearLabel(1990, 1999), '1990s');
  assert.equal(yearLabel(null, 1979), 'Before 1980');
  assert.equal(yearLabel(2015, 2015), '2015');
  assert.equal(yearLabel(2010, 2015), '2010–2015');
  assert.equal(yearLabel(2001, null), 'From 2001');
  assert.equal(yearLabel(null, 1950), 'Until 1950');
  assert.deepEqual([withYears(state(), 2015, 2010).yearFrom, withYears(state(), 2015, 2010).yearTo], [2010, 2015]);
  assert.equal(parseYearInput(' 2015 '), 2015);
  assert.equal(parseYearInput('1899'), null);
  assert.equal(parseYearInput('2200'), null);
  assert.equal(parseYearInput('20x5'), null);
  assert.equal(parseYearInput('15'), null);
  assert.deepEqual(customYearRange('2015', '2010'), {from: 2010, to: 2015});
  assert.deepEqual(customYearRange('', '1975'), {from: null, to: 1975});
  assert.deepEqual(customYearRange('2001', ''), {from: 2001, to: null});
  assert.equal(customYearRange('', '  '), null);
  assert.equal(customYearRange('2015', '20x0'), null);
});

test('chip values: Type reads Movies in browse by default, genres fall back to a count before names load', () => {
  assert.equal(typeChipValue(state(), 'search'), null);
  assert.equal(typeChipValue(state({ratingMin: 7}), 'browse'), 'Movies');
  assert.equal(typeChipValue(state({type: 'tv'}), 'browse'), 'TV shows');
  assert.equal(typeChipValue(state({type: 'person'}), 'start'), 'People');
  assert.equal(genreLabel([], GENRES), null);
  assert.equal(genreLabel([878], GENRES), 'Science Fiction');
  assert.equal(genreLabel([878, 18], GENRES), 'Science Fiction, Drama');
  assert.equal(genreLabel([878], []), '1 genre');
  assert.equal(genreLabel([878, 18], []), '2 genres');
  assert.equal(ratingLabel(null), null);
  assert.equal(ratingLabel(7), '7+');
  assert.equal(ratingLabel(7.5), '7.5+');
});

test('discover params send the region only when services filter the results', () => {
  assert.equal(discoverParamsFor(state({type: 'tv'}), 'US').region, null);
  assert.equal(discoverParamsFor(state({ratingMin: 7}), 'US').type, 'movie');
  const services = withServices(state({type: 'movie'}), [8, 337]);
  assert.deepEqual([services.providers, services.monetization], [[8, 337], ['stream', 'free', 'ads']]);
  assert.equal(discoverParamsFor(services, 'IN').region, 'IN');
});
