import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MovieTitle} from './catalog';
import type {FactsLookup, TitleFacts} from './insights';
import {diaryInsights, INSIGHTS_MAX_ENTRIES, insightYears, titleFacts} from './insights';
import type {EntryKey} from './keys';
import type {DiaryEntry, HalfStars} from './library';

function entry(id: string, overrides: Partial<DiaryEntry> = {}): DiaryEntry {
  return {
    id,
    key: 'movie:1',
    snapshot: {title: 'A movie', year: 2024, posterPath: null, slug: 'a-movie'},
    watchedOn: '2026-09-19',
    rating: null,
    note: '',
    rewatch: false,
    createdAt: 100,
    updatedAt: 100,
    deletedAt: 0,
    ...overrides,
  };
}

function lookup(table: Partial<Record<EntryKey, TitleFacts>>): FactsLookup {
  return (key) => table[key] ?? null;
}

const YEAR = {year: 2026};

test('an empty diary or an empty year invents no ratings, runtime or genres', () => {
  const empty = diaryInsights([], YEAR);
  assert.equal(empty.watches, 0);
  assert.equal(empty.averageRating, null);
  assert.equal(empty.knownRuntimeMinutes, 0);
  assert.deepEqual(empty.topGenres, []);
  assert.deepEqual(empty.topRated, []);
  assert.equal(empty.months.length, 12);
  assert.ok(empty.months.every((month) => month.count === 0));
  assert.deepEqual(diaryInsights([entry('one')], {year: 2025}), diaryInsights([], {year: 2025}));
});

test('rewatches count as watches and runtime while distinct titles stay unique', () => {
  const facts = lookup({
    'movie:1': {runtimeMinutes: 100, genres: ['Drama', 'Thriller', 'drama', ' Drama ']},
    'movie:2': {runtimeMinutes: 90, genres: ['Thriller']},
  });
  const result = diaryInsights([
    entry('first', {rating: 10}),
    entry('rewatch', {rating: 8, watchedOn: '2026-09-20', rewatch: true}),
    entry('second', {key: 'movie:2', snapshot: {title: 'Second', year: 2020, posterPath: null, slug: ''}}),
  ], YEAR, facts);
  assert.equal(result.watches, 3);
  assert.equal(result.distinctTitles, 2);
  assert.equal(result.repeatWatches, 1);
  assert.equal(result.ratedWatches, 2);
  assert.equal(result.averageRating, 4.5);
  assert.equal(result.knownRuntimeMinutes, 290);
  assert.equal(result.unknownRuntimeCount, 0);
  assert.deepEqual(result.topGenres, [{name: 'Thriller', count: 3}, {name: 'Drama', count: 2}]);
  assert.equal(result.topRated[0].rating, 4);
  assert.equal(result.topRated[0].watches, 2);
});

test('the year and month come from the written calendar date, not edit times or UTC conversions', () => {
  const rows = [
    entry('december', {watchedOn: '2025-12-31', updatedAt: 9999, rating: 10}),
    entry('january', {watchedOn: '2026-01-01', updatedAt: 1, rating: 2}),
    entry('march', {watchedOn: '2026-03-15', rating: 8}),
  ];
  const year = diaryInsights(rows, YEAR);
  assert.equal(year.watches, 2);
  assert.deepEqual(year.months.filter((month) => month.count > 0), [{month: 1, count: 1}, {month: 3, count: 1}]);
  const january = diaryInsights(rows, {year: 2026, month: 1});
  assert.equal(january.watches, 1);
  assert.equal(january.averageRating, 1);
  assert.deepEqual(january.months, [{month: 1, count: 1}]);
});

test('watched marks without a date stay out of yearly insights', () => {
  const result = diaryInsights([entry('w1_42', {watchedOn: null, key: 'movie:42'}), entry('dated')], YEAR);
  assert.equal(result.watches, 1);
  assert.deepEqual(insightYears([entry('w1_42', {watchedOn: null})]), []);
});

test('highest rated uses the latest rated viewing of each title, not its maximum rating', () => {
  const rows = [
    entry('old', {watchedOn: '2026-09-01', rating: 10, updatedAt: 9999}),
    entry('new', {watchedOn: '2026-09-02', rating: 3, updatedAt: 1}),
    entry('unrated', {watchedOn: '2026-09-03', rating: null}),
    entry('other', {key: 'movie:2', snapshot: {title: 'Another movie', year: 2021, posterPath: null, slug: ''}, rating: 8}),
  ];
  const result = diaryInsights(rows, YEAR);
  assert.deepEqual(result.topRated.map((item) => [item.key, item.rating, item.watches]), [['movie:2', 4, 1], ['movie:1', 1.5, 3]]);
  assert.equal(result.averageRating, 3.5);
});

test('half-star ratings stay precise and malformed ratings count as unrated', () => {
  const invalid = [Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 11, 1.5, '10', undefined];
  const result = diaryInsights([
    entry('half', {rating: 1}),
    ...invalid.map((rating, index) => entry(`invalid-${index}`, {rating: rating as unknown as HalfStars})),
  ], YEAR);
  assert.equal(result.watches, 9);
  assert.equal(result.ratedWatches, 1);
  assert.equal(result.averageRating, 0.5);
  assert.equal(result.topRated[0].rating, 0.5);
});

test('unknown runtimes are counted explicitly and never add guessed minutes', () => {
  const invalid = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1441, 0.5, '100', undefined, null];
  const table: Partial<Record<EntryKey, TitleFacts>> = {'movie:1': {runtimeMinutes: 1440, genres: []}};
  invalid.forEach((runtimeMinutes, index) => {
    table[`movie:${index + 10}` as EntryKey] = {runtimeMinutes: runtimeMinutes as number | null, genres: []};
  });
  const result = diaryInsights([
    entry('known'),
    ...invalid.map((_, index) => entry(`unknown-${index}`, {key: `movie:${index + 10}` as EntryKey})),
    entry('no-facts', {key: 'movie:999'}),
  ], YEAR, lookup(table));
  assert.equal(result.knownRuntimeMinutes, 1440);
  assert.equal(result.unknownRuntimeCount, invalid.length + 1);
  assert.equal(result.watches, invalid.length + 2);
});

test('TV entries count as shows and never add an episode runtime as hours', () => {
  const result = diaryInsights([
    entry('show', {key: 'tv:1399', snapshot: {title: 'A show', year: 2011, posterPath: null, slug: ''}}),
    entry('no-facts', {key: 'movie:12'}),
    entry('movie'),
  ], YEAR, lookup({'tv:1399': {runtimeMinutes: 60, genres: ['Drama']}, 'movie:1': {runtimeMinutes: 120, genres: []}}));
  assert.equal(result.tvShows, 1);
  assert.equal(result.movies, 2);
  assert.equal(result.knownRuntimeMinutes, 120);
  assert.equal(result.unknownRuntimeCount, 2);
  assert.deepEqual(result.topGenres, [{name: 'Drama', count: 1}]);
});

test('deleted entries and invalid dates never count', () => {
  const invalid = ['1900-02-29', '2026-02-29', '2026-09-31', '2026-00-01', '2026-13-01', '2026-9-01', '2026-09-01T00:00:00Z', '1899-12-31'];
  const result = diaryInsights([
    entry('leap', {watchedOn: '2024-02-29'}),
    entry('deleted', {deletedAt: 200}),
    ...invalid.map((watchedOn, index) => entry(`invalid-${index}`, {watchedOn})),
  ], {year: 2024});
  assert.equal(result.watches, 1);
  assert.equal(diaryInsights([entry('one')], {year: 2026, month: 13}).watches, 0);
  assert.equal(diaryInsights([entry('one')], {year: 1899}).watches, 0);
});

test('a later revision of the same entry wins before the year is selected', () => {
  const rows = [
    entry('moved', {watchedOn: '2025-08-01', updatedAt: 10}),
    entry('moved', {watchedOn: '2026-09-01', updatedAt: 20}),
    entry('gone', {watchedOn: '2025-08-02', updatedAt: 10}),
    entry('gone', {watchedOn: '2025-08-02', updatedAt: 10, deletedAt: 30}),
  ];
  assert.equal(diaryInsights(rows, {year: 2025}).watches, 0);
  assert.equal(diaryInsights(rows, YEAR).watches, 1);
  assert.deepEqual(diaryInsights(rows, YEAR), diaryInsights([...rows].reverse(), YEAR));
  assert.deepEqual(insightYears(rows), [2026]);
});

test('ranked lists have stable ties and their documented maximum length', () => {
  const titles = ['Zulu', 'Echo', 'Charlie', 'Bravo', 'Alpha', 'Delta', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet', 'Kilo'];
  const table: Partial<Record<EntryKey, TitleFacts>> = {};
  const rows = titles.map((title, index) => {
    const key = `movie:${index + 1}` as EntryKey;
    table[key] = {runtimeMinutes: 100, genres: [title]};
    return entry(`entry-${index}`, {key, snapshot: {title, year: 2020, posterPath: null, slug: ''}, rating: 9});
  });
  const result = diaryInsights(rows, YEAR, lookup(table));
  assert.deepEqual(result.topRated.map((item) => item.snapshot.title), ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet']);
  assert.deepEqual(result.topGenres.map((item) => item.name), ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']);
  assert.deepEqual(result, diaryInsights([...rows].reverse(), YEAR, lookup(table)));
});

test('oversized inputs are refused rather than shown as complete totals, and inputs are never mutated', () => {
  const tooMany = diaryInsights(Array.from({length: INSIGHTS_MAX_ENTRIES + 1}, (_, index) => entry(`e${index}`)), YEAR);
  assert.equal(tooMany.entriesTruncated, true);
  assert.equal(tooMany.watches, 0);
  const source = entry('one', {rating: 10});
  const before = structuredClone(source);
  const result = diaryInsights([source], YEAR);
  assert.deepEqual(source, before);
  result.topRated[0].snapshot.title = 'Changed';
  assert.equal(source.snapshot.title, 'A movie');
});

test('a top rated title carries the rating the member gave it, never the catalog rating its snapshot keeps', () => {
  const snapshot = {title: 'Heat', year: 1995, posterPath: '/heatposter12.jpg', slug: 'heat', backdropPath: '/heatbackdrop1.jpg', rating: 6.1, genres: ['Crime']};
  const source = entry('one', {rating: 10, snapshot});
  const result = diaryInsights([source], YEAR);
  assert.equal(result.topRated[0].rating, 5);
  assert.deepEqual(result.topRated[0].snapshot, {title: 'Heat', year: 1995, posterPath: '/heatposter12.jpg', slug: 'heat', backdropPath: '/heatbackdrop1.jpg', genres: ['Crime']});
  assert.equal('rating' in result.topRated[0].snapshot, false);
  assert.equal(source.snapshot.rating, 6.1);
});

test('years with dated watches are listed newest first', () => {
  assert.deepEqual(insightYears([entry('a', {watchedOn: '2024-01-02'}), entry('b'), entry('c', {watchedOn: '2024-05-01'})]), [2026, 2024]);
});

test('a movie title gives the runtime and genre names the insights count', () => {
  const movie = {runtimeMinutes: 148, genres: [{name: 'Action', slug: 'action'}, {name: 'Sci-Fi', slug: 'sci-fi'}]} as unknown as MovieTitle;
  assert.deepEqual(titleFacts(movie), {runtimeMinutes: 148, genres: ['Action', 'Sci-Fi']});
  assert.deepEqual(titleFacts({runtimeMinutes: null, genres: []} as unknown as MovieTitle), {runtimeMinutes: null, genres: []});
});
