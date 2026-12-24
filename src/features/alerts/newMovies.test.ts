import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieSummary} from '@/core/domain/catalog';
import type {AlertMovie} from './newMovies';
import {
  alertMoviesFrom,
  buildNotificationBatch,
  buildNotificationContent,
  catalogMovies,
  filterNotifiableMovies,
  isWithinQuietHours,
  NOTIFICATION_BURST_LIMIT,
  notificationQuerySignature,
  quietHoursEndAt,
  selectNewMovies,
} from './newMovies';

const movie = (id: number, title: string): AlertMovie => ({id, title, year: 2026, rating: 0, genres: []});
const rated = (id: number, rating: number, genres: string[]): AlertMovie => ({id, title: `M${id}`, year: 2026, rating, genres});
const at = (hour: number, minute = 0) => new Date(2026, 2, 1, hour, minute, 0, 0);

test('selectNewMovies returns only ids absent from the cache', () => {
  const result = selectNewMovies(new Set([1, 2, 3]), [movie(3, 'C'), movie(4, 'D'), movie(5, 'E')]);
  assert.deepEqual(result.map((item) => item.id), [4, 5]);
  assert.deepEqual(selectNewMovies(new Set([1, 2]), [movie(1, 'A'), movie(2, 'B')]), []);
});

test('one new movie links to the movie and several become a count with a three-title preview', () => {
  const single = buildNotificationContent([movie(42, 'Dune')]);
  assert.deepEqual(single, {title: 'New movie added', body: 'Dune', data: {movieId: 42}});
  const several = buildNotificationContent([movie(1, 'A'), movie(2, 'B'), movie(3, 'C'), movie(4, 'D')]);
  assert.deepEqual(several, {title: '4 new movies', body: 'A, B, C', data: {count: 4}});
});

test('the rating floor is inclusive and genres match case-insensitively, together or apart', () => {
  assert.deepEqual(filterNotifiableMovies([rated(1, 6.9, []), rated(2, 7, []), rated(3, 8.4, [])], {minimumRating: 7, genre: null}).map((item) => item.id), [2, 3]);
  const everything = [rated(1, 0, []), rated(2, 3.2, ['Drama'])];
  assert.deepEqual(filterNotifiableMovies(everything, {minimumRating: 0, genre: null}), everything);
  assert.deepEqual(filterNotifiableMovies([rated(1, 8, ['Sci-Fi']), rated(2, 8, ['Drama'])], {minimumRating: 0, genre: 'sci-fi'}).map((item) => item.id), [1]);
  assert.deepEqual(filterNotifiableMovies([rated(1, 6, ['Action']), rated(2, 9, ['Action']), rated(3, 9, ['Comedy'])], {minimumRating: 7, genre: 'action'}).map((item) => item.id), [2]);
});

test('quiet hours wrap midnight, stay inside one day, and an empty window is never quiet', () => {
  for (const [hour, quiet] of [[23, true], [3, true], [22, true], [8, false], [9, false], [21, false]] as const) assert.equal(isWithinQuietHours(at(hour), 22, 8), quiet, String(hour));
  for (const [hour, quiet] of [[12, true], [20, false], [8, false]] as const) assert.equal(isWithinQuietHours(at(hour), 9, 17), quiet, String(hour));
  assert.equal(isWithinQuietHours(at(8), 8, 8), false);
  assert.equal(isWithinQuietHours(at(3), 8, 8), false);
});

test('a deferred alert lands on the next occurrence of the quiet-hours end', () => {
  assert.deepEqual(quietHoursEndAt(at(23, 30), 22, 8), new Date(2026, 2, 2, 8, 0, 0, 0));
  assert.deepEqual(quietHoursEndAt(at(3, 30), 22, 8), new Date(2026, 2, 1, 8, 0, 0, 0));
  assert.equal(quietHoursEndAt(at(12), 22, 8), null);
});

test('one alert per title splits only under the burst limit and otherwise stays one summary', () => {
  const three = [movie(1, 'A'), movie(2, 'B'), movie(3, 'C')];
  assert.deepEqual(buildNotificationBatch(three, true, NOTIFICATION_BURST_LIMIT).map((item) => item.data), [{movieId: 1}, {movieId: 2}, {movieId: 3}]);
  const six = [1, 2, 3, 4, 5, 6].map((id) => movie(id, `M${id}`));
  assert.deepEqual(buildNotificationBatch(six, true, NOTIFICATION_BURST_LIMIT).map((item) => item.data), [{count: 6}]);
  assert.equal(buildNotificationBatch(three, false, NOTIFICATION_BURST_LIMIT).length, 1);
});

test('the query signature distinguishes every quality including all, as v1 stored it', () => {
  assert.equal(notificationQuerySignature(null), 'q:all');
  assert.equal(notificationQuerySignature('2160p'), 'q:2160p');
  assert.notEqual(notificationQuerySignature('1080p'), notificationQuerySignature('1080p.x265'));
});

test('catalog results become alert movies with genre names and a zero rating when unrated', () => {
  const summary = (id: number, rating: number | null): MovieSummary => ({
    key: `movie:${id}`, type: 'movie', id, slug: `m-${id}`, title: `Movie ${id}`, originalTitle: `Movie ${id}`, year: 2026, releaseDate: null,
    overview: '', posterPath: null, backdropPath: null, rating, voteCount: null,
    genres: [{name: 'Sci-Fi', slug: 'sci-fi'}, {name: 'Music', slug: null}], originalLanguage: 'en',
  });
  assert.deepEqual(alertMoviesFrom([summary(7, 7.4), summary(8, null)]), [
    {id: 7, title: 'Movie 7', year: 2026, rating: 7.4, genres: ['Sci-Fi', 'Music']},
    {id: 8, title: 'Movie 8', year: 2026, rating: 0, genres: ['Sci-Fi', 'Music']},
  ]);
});

test('a cached catalog keeps only well-formed, distinct movies', () => {
  assert.deepEqual(catalogMovies([
    {id: 1, title: 'One', year: 2020, rating: 7, genres: ['Drama']},
    {id: 1, title: 'Again', year: 2020, rating: 7, genres: []},
    {id: 0, title: 'Zero', genres: []},
    {id: 2, title: 'Two', rating: 'high', genres: ['Action', 3]},
    {id: 3, title: 'Three', rating: Number.NaN, genres: []},
    {id: 4, title: 5, genres: []},
    null,
  ]), [
    {id: 1, title: 'One', year: 2020, rating: 7, genres: ['Drama']},
    {id: 3, title: 'Three', year: null, rating: 0, genres: []},
  ]);
  assert.deepEqual(catalogMovies({movies: []}), []);
});
