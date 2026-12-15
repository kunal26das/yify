import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ResolvedTitle} from '../api';
import type {DiaryState, ListsState, RecentState, WatchlistState} from '../library';
import {
  diaryLegacyKeys,
  listsLegacyKeys,
  recentLegacyKeys,
  rekeyDiary,
  rekeyLists,
  rekeyRecent,
  rekeyWatchlist,
  resolvedSnapshot,
  watchlistLegacyKeys,
} from './rekey';

const MATRIX: ResolvedTitle = {key: 'movie:603', slug: 'the-matrix', title: 'The Matrix', year: 1999, posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', imdbId: 'tt0133093'};
const OLD = {title: 'Matrix (v1)', year: 1999, posterPath: null, slug: ''};
const S = resolvedSnapshot(MATRIX);

test('a legacy watchlist entry merges into the resolved one, keeping the earlier addition', () => {
  const state: WatchlistState = {entries: {'v1:8462': {addedAt: 50, snapshot: OLD}, 'movie:603': {addedAt: 90, snapshot: OLD}}, removed: {}};
  assert.deepEqual(rekeyWatchlist(state, 'v1:8462', MATRIX), {entries: {'movie:603': {addedAt: 50, snapshot: S}}, removed: {}});
});

test('rekey respects tombstones from either key', () => {
  const removedLater: WatchlistState = {entries: {'v1:8462': {addedAt: 50, snapshot: OLD}}, removed: {'movie:603': 70}};
  assert.deepEqual(rekeyWatchlist(removedLater, 'v1:8462', MATRIX), {entries: {}, removed: {'movie:603': 70}});
  const addedLater: WatchlistState = {entries: {'movie:603': {addedAt: 200, snapshot: OLD}}, removed: {'v1:8462': 100}};
  assert.deepEqual(rekeyWatchlist(addedLater, 'v1:8462', MATRIX), {entries: {'movie:603': {addedAt: 200, snapshot: S}}, removed: {}});
});

test('rekey is idempotent and a state without the legacy key is unchanged', () => {
  const state: WatchlistState = {entries: {'imdb:tt0133093': {addedAt: 5, snapshot: OLD}}, removed: {}};
  const once = rekeyWatchlist(state, 'imdb:tt0133093', MATRIX);
  assert.deepEqual(rekeyWatchlist(once, 'imdb:tt0133093', MATRIX), once);
  assert.equal(rekeyWatchlist(once, 'v1:1', MATRIX), once);
  assert.deepEqual(watchlistLegacyKeys(once), []);
});

test('diary entries change key and snapshot but keep their ids, and tombstones stay minimal', () => {
  const state: DiaryState = {clearedAt: 0, entries: {
    j_a: {id: 'j_a', key: 'v1:8462', snapshot: OLD, watchedOn: '2026-01-01', rating: 8, note: 'n', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0},
    j_b: {id: 'j_b', key: 'v1:8462', snapshot: {title: 'Removed entry', year: null, posterPath: null, slug: ''}, watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 2, updatedAt: 2, deletedAt: 3},
  }};
  const next = rekeyDiary(state, 'v1:8462', MATRIX);
  assert.deepEqual(diaryLegacyKeys(next), []);
  assert.equal(next.entries.j_a.key, 'movie:603');
  assert.deepEqual(next.entries.j_a.snapshot, S);
  assert.equal(next.entries.j_a.updatedAt, 1);
  assert.equal(next.entries.j_b.snapshot.title, 'Removed entry');
});

test('list items of both keys merge last-writer-wins with a removal winning ties', () => {
  const state: ListsState = {clearedAt: 0, lists: {c_fav: {id: 'c_fav', name: 'Fav', createdAt: 1, updatedAt: 1, removedAt: 0, items: {
    'v1:8462': {at: 30, value: true, snapshot: OLD},
    'movie:603': {at: 30, value: false, snapshot: OLD},
  }}}};
  const next = rekeyLists(state, 'v1:8462', MATRIX);
  assert.deepEqual(next.lists.c_fav.items, {'movie:603': {at: 30, value: false, snapshot: S}});
  assert.deepEqual(listsLegacyKeys(next), []);
});

test('recent keeps the latest view of either key', () => {
  const state: RecentState = {clearedAt: 0, removed: {}, entries: {'imdb:tt0133093': {viewedAt: 40, snapshot: OLD}, 'movie:603': {viewedAt: 20, snapshot: OLD}}};
  assert.deepEqual(rekeyRecent(state, 'imdb:tt0133093', MATRIX), {clearedAt: 0, removed: {}, entries: {'movie:603': {viewedAt: 40, snapshot: S}}});
  assert.deepEqual(recentLegacyKeys(state), ['imdb:tt0133093']);
});
