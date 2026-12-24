import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import type {WatchlistSelection} from './watchlistView';
import {hasFilters, NO_FILTERS, selectWatchlist, SORT_LABELS, SORT_ORDER, titleCount} from './watchlistView';

function entry(key: string, title: string, addedAt: number, year: number | null = 2020): LibraryEntry {
  return {key: key as EntryKey, addedAt, snapshot: {title, year, posterPath: null, slug: ''}};
}

const entries = [
  entry('movie:1', 'Zulu', 40, 2010),
  entry('movie:2', 'Amélie', 30, 2001),
  entry('tv:3', 'Bright Lights', 20, 2026),
  entry('movie:4', 'Unknown year', 10, null),
];

const watched = new Set<EntryKey>(['movie:2']);
const onServices = new Set<EntryKey>(['movie:1', 'tv:3']);
const ratings: Partial<Record<EntryKey, number>> = {'movie:1': 6.5, 'movie:2': 7.9, 'tv:3': 7.9};

function select(overrides: Partial<WatchlistSelection> = {}): string[] {
  return selectWatchlist(entries, {
    query: '',
    filters: NO_FILTERS,
    sort: 'added',
    isWatched: (key) => watched.has(key),
    isOnServices: (key) => onServices.has(key),
    ratingOf: (key) => ratings[key] ?? null,
    ...overrides,
  }).map((item) => item.key);
}

test('search, type, watched and services filters compose', () => {
  assert.deepEqual(select({query: '  AMELIE '}), ['movie:2']);
  assert.deepEqual(select({filters: {...NO_FILTERS, movies: true}}), ['movie:1', 'movie:2', 'movie:4']);
  assert.deepEqual(select({filters: {...NO_FILTERS, tv: true}}), ['tv:3']);
  assert.deepEqual(select({filters: {...NO_FILTERS, movies: true, tv: true}}), ['movie:1', 'movie:2', 'tv:3', 'movie:4']);
  assert.deepEqual(select({filters: {...NO_FILTERS, notWatched: true}}), ['movie:1', 'tv:3', 'movie:4']);
  assert.deepEqual(select({filters: {...NO_FILTERS, onServices: true, movies: true}}), ['movie:1']);
  assert.deepEqual(select({query: 'no such title'}), []);
});

test('saved order is newest first, sorting is stable and never mutates saved data', () => {
  const original = [...entries];
  assert.deepEqual(select(), ['movie:1', 'movie:2', 'tv:3', 'movie:4']);
  assert.deepEqual(select({sort: 'title'}), ['movie:2', 'tv:3', 'movie:4', 'movie:1']);
  assert.deepEqual(select({sort: 'year'}), ['tv:3', 'movie:1', 'movie:2', 'movie:4']);
  assert.deepEqual(select({sort: 'rating'}), ['movie:2', 'tv:3', 'movie:1', 'movie:4']);
  assert.deepEqual(entries, original);
});

test('the rating sort uses the rating each saved title shows, and the cached title rating where the snapshot has none', () => {
  const rated = [
    {...entry('movie:5', 'Saved with a rating', 50), snapshot: {title: 'Saved with a rating', year: 2020, posterPath: null, slug: '', rating: 8.4}},
    {...entry('movie:1', 'Zulu', 40, 2010), snapshot: {title: 'Zulu', year: 2010, posterPath: null, slug: '', rating: 5.2}},
    ...entries.slice(1),
  ];
  const order = selectWatchlist(rated, {
    query: '',
    filters: NO_FILTERS,
    sort: 'rating',
    isWatched: () => false,
    isOnServices: () => false,
    ratingOf: (key) => ratings[key] ?? null,
  }).map((item) => item.key);
  assert.deepEqual(order, ['movie:5', 'movie:2', 'tv:3', 'movie:1', 'movie:4']);
});

test('filter state and counts read naturally', () => {
  assert.equal(hasFilters(NO_FILTERS), false);
  assert.equal(hasFilters({...NO_FILTERS, notWatched: true}), true);
  assert.equal(titleCount(1), '1 title');
  assert.equal(titleCount(23), '23 titles');
  assert.equal(titleCount(2000), '2,000 titles');
});

test('the sort options name the rating without a source', () => {
  assert.deepEqual(SORT_ORDER.map((sort) => SORT_LABELS[sort]), ['Recently added', 'Title A–Z', 'Release year', 'Rating']);
});
