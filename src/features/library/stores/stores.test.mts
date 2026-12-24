import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {DiaryEntry, DiaryState, HalfStars, ListsState, RecentState, TitleSnapshot, UserList, WatchlistState} from '@/core/domain/library';
import type {Revisioned} from '@/core/storage/keys';
import type {ListResult} from '@/features/library/public/lists';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {libraryMocks, memoryKv, snapshot} from '../testing/library.mts';
import type {MemoryKv} from '../testing/library.mts';

type WatchlistModule = typeof import('@/features/library/public/watchlist');
type DiaryModule = typeof import('@/features/library/public/diary');
type ListsModule = typeof import('@/features/library/public/lists');
type RecentModule = typeof import('@/features/library/public/recent');
type BackfillModule = typeof import('@/features/library/public/backfill');

const WATCHLIST = 'src/features/library/public/watchlist.ts';
const DIARY = 'src/features/library/public/diary.ts';
const LISTS = 'src/features/library/public/lists.ts';
const RECENT = 'src/features/library/public/recent.ts';
const BACKFILL = 'src/features/library/public/backfill.ts';
const STORES = {
  watchlist: 'src/features/library/stores/watchlistStore.ts',
  diary: 'src/features/library/stores/diaryStore.ts',
  lists: 'src/features/library/stores/listsStore.ts',
  recent: 'src/features/library/stores/recentStore.ts',
};

function stored<State>(kv: MemoryKv, key: string): Revisioned<State> | null {
  const text = kv.data.get(key);
  return text === undefined ? null : JSON.parse(text).d;
}

function seed(kv: MemoryKv, key: string, state: unknown, rev = 1): void {
  kv.data.set(key, JSON.stringify({v: 1, d: {rev, state}}));
}

function watchlistOf(count: number, start = 1): WatchlistState {
  const entries: WatchlistState['entries'] = {};
  for (let index = start; index < start + count; index += 1) entries[`movie:${index}`] = {addedAt: index, snapshot: snapshot(`Title ${index}`)};
  return {entries, removed: {}};
}

function messages(showSnackbar: Spy): string[] {
  return showSnackbar.calls.map(([request]) => request.message);
}

test('watchlist toggles persist with a bumped revision and strictly increasing stamps', () => {
  const env = libraryMocks();
  const watchlist = env.load<WatchlistModule>(WATCHLIST);
  assert.equal(watchlist.toggleWatchlist('movie:603', snapshot('The Matrix', 1999)), 'added');
  env.clock.clock.time -= 60_000;
  assert.equal(watchlist.toggleWatchlist('tv:1399', snapshot('Game of Thrones', 2011)), 'added');
  const saved = stored<WatchlistState>(env.kv, 'v2.library.watchlist')!;
  assert.equal(saved.rev, 2);
  assert.ok(saved.state.entries['tv:1399']!.addedAt > saved.state.entries['movie:603']!.addedAt);
  assert.equal(watchlist.toggleWatchlist('movie:603', snapshot('The Matrix', 1999)), 'removed');
  const after = stored<WatchlistState>(env.kv, 'v2.library.watchlist')!;
  assert.equal(after.state.entries['movie:603'], undefined);
  assert.ok(after.state.removed['movie:603']! > after.state.entries['tv:1399']!.addedAt);
});

test('a full watchlist refuses new titles with the limit copy and keeps every saved one', () => {
  const env = libraryMocks();
  seed(env.kv, 'v2.library.watchlist', watchlistOf(2000));
  const watchlist = env.load<WatchlistModule>(WATCHLIST);
  assert.equal(watchlist.toggleWatchlist('movie:99999', snapshot('One too many')), 'full');
  assert.deepEqual(messages(env.showSnackbar), ['Your watchlist is full (2,000 titles). Remove some titles to add more.']);
  assert.equal(env.showSnackbar.calls[0][0].duration, 'long');
  assert.equal(Object.keys(stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state.entries).length, 2000);
  assert.equal(watchlist.toggleWatchlist('movie:1', snapshot('Title 1')), 'removed');
  assert.equal(watchlist.toggleWatchlist('movie:99999', snapshot('Now it fits')), 'added');
});

test('a watchlist whose payload would pass its byte budget refuses the addition', () => {
  const env = libraryMocks();
  const entries: WatchlistState['entries'] = {};
  for (let index = 1; index <= 1300; index += 1) entries[`movie:${index}`] = {addedAt: index, snapshot: {title: 'T'.repeat(290), year: 2020, posterPath: null, slug: ''}};
  seed(env.kv, 'v2.library.watchlist', {entries, removed: {}});
  const watchlist = env.load<WatchlistModule>(WATCHLIST);
  assert.equal(watchlist.toggleWatchlist('movie:5000', {title: 'T'.repeat(290), year: 2020, posterPath: null, slug: ''}), 'full');
  assert.equal(messages(env.showSnackbar)[0], 'Your watchlist is full (2,000 titles). Remove some titles to add more.');
});

test('sync merges above the watchlist cap never evict entries', () => {
  const env = libraryMocks();
  const store = env.load<typeof import('@/features/library/stores/watchlistStore')>(STORES.watchlist);
  store.watchlistStore.access.apply(watchlistOf(2500), {dirty: true});
  assert.equal(store.liveWatchlist(store.watchlistStore.state()).length, 2500);
  assert.equal(store.addToWatchlist('movie:90000', snapshot('Blocked')), 'full');
});

test('watchlist removal returns the entry and undo restores it so it beats the tombstone', () => {
  const env = libraryMocks();
  const watchlist = env.load<WatchlistModule>(WATCHLIST);
  watchlist.toggleWatchlist('movie:1', snapshot('Heat', 1995));
  const removed = watchlist.removeFromWatchlist('movie:1')!;
  assert.equal(removed.key, 'movie:1');
  assert.equal(watchlist.removeFromWatchlist('movie:1'), null);
  watchlist.restoreWatchlistEntry(removed);
  const state = stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state;
  assert.equal(state.entries['movie:1']!.snapshot.title, 'Heat');
  assert.equal(state.removed['movie:1'], undefined);
});

test('diary entries get new ids, clean stamps and an undoable tombstone', () => {
  const env = libraryMocks();
  const diary = env.load<DiaryModule>(DIARY);
  const entry = diary.logWatch({key: 'movie:603', snapshot: snapshot('The Matrix', 1999), watchedOn: '2026-11-01', rating: 9, note: 'x'.repeat(1200), rewatch: false}) as DiaryEntry;
  assert.match(entry.id, /^d_[a-z0-9]+_[a-z0-9]{10}$/);
  assert.equal(entry.note.length, 1000);
  assert.equal(entry.createdAt, entry.updatedAt);
  const updated = diary.updateEntry(entry.id, {rating: 10, note: 'Better'})!;
  assert.equal(updated.rating, 10);
  assert.ok(updated.updatedAt > entry.updatedAt);
  const removed = diary.removeEntry(entry.id)!;
  assert.equal(removed.note, 'Better');
  const tomb = stored<DiaryState>(env.kv, 'v2.library.diary')!.state.entries[entry.id];
  assert.deepEqual([tomb.snapshot.title, tomb.note, tomb.rating, tomb.deletedAt > 0], ['Removed entry', '', null, true]);
  assert.equal(diary.updateEntry(entry.id, {rating: 1}), null);
  diary.restoreEntry(removed);
  const restored = stored<DiaryState>(env.kv, 'v2.library.diary')!.state.entries[entry.id];
  assert.deepEqual([restored.note, restored.deletedAt, restored.updatedAt > tomb.deletedAt], ['Better', 0, true]);
});

test('a future watch date is replaced by today and an invalid rating by no rating', () => {
  const env = libraryMocks({clock: undefined});
  const diary = env.load<DiaryModule>(DIARY);
  const entry = diary.logWatch({key: 'movie:1', snapshot: snapshot('A'), watchedOn: '2999-01-01', rating: 11 as HalfStars, note: '', rewatch: false}) as DiaryEntry;
  assert.notEqual(entry.watchedOn, '2999-01-01');
  assert.equal(entry.rating, null);
});

test('a diary with 2,500 live entries refuses another with the limit copy', () => {
  const env = libraryMocks();
  const entries: DiaryState['entries'] = {};
  for (let index = 0; index < 2500; index += 1) {
    const id = `j_${index}`;
    entries[id] = {id, key: 'movie:1', snapshot: snapshot('A'), watchedOn: '2026-01-01', rating: null, note: '', rewatch: false, createdAt: index + 1, updatedAt: index + 1, deletedAt: 0};
  }
  seed(env.kv, 'v2.library.diary', {entries, clearedAt: 0});
  const diary = env.load<DiaryModule>(DIARY);
  assert.equal(diary.logWatch({key: 'movie:2', snapshot: snapshot('B'), watchedOn: '2026-01-02', rating: null, note: '', rewatch: false}), 'full');
  assert.deepEqual(messages(env.showSnackbar), ['Your diary is full. Remove some entries to add more.']);
  assert.equal(env.showSnackbar.calls[0][0].duration, 'long');
});

test('a diary near its 800,000-byte budget refuses an entry that would pass it', () => {
  const env = libraryMocks();
  const entries: DiaryState['entries'] = {};
  for (let index = 0; index < 740; index += 1) {
    const id = `j_${index}`;
    entries[id] = {id, key: 'movie:1', snapshot: snapshot('A'), watchedOn: '2026-01-01', rating: null, note: '"\\'.repeat(500), rewatch: false, createdAt: index + 1, updatedAt: index + 1, deletedAt: 0};
  }
  seed(env.kv, 'v2.library.diary', {entries, clearedAt: 0});
  const diary = env.load<DiaryModule>(DIARY);
  assert.equal(diary.logWatch({key: 'movie:2', snapshot: snapshot('B'), watchedOn: '2026-01-02', rating: null, note: '"\\'.repeat(500), rewatch: false}), 'full');
  assert.equal(messages(env.showSnackbar)[0], 'Your diary is full. Remove some entries to add more.');
});

test('lists refuse empty and duplicate names case-insensitively and rename keeps its own name', () => {
  const env = libraryMocks();
  const lists = env.load<ListsModule>(LISTS);
  const created = lists.createList('  Date   night ');
  assert.equal(created.ok, true);
  assert.equal(created.list.name, 'Date night');
  assert.match(created.list.id, /^l_/);
  assert.deepEqual(lists.createList('   '), {ok: false, reason: 'empty'});
  assert.deepEqual(lists.createList('DATE NIGHT'), {ok: false, reason: 'duplicate'});
  assert.equal(lists.renameList(created.list.id, 'date night').ok, true);
  assert.equal(lists.createList('Comfort shows').ok, true);
  assert.deepEqual(lists.renameList(created.list.id, 'comfort SHOWS'), {ok: false, reason: 'duplicate'});
  assert.deepEqual(env.showSnackbar.calls, []);
});

function listsOf(count: number, removed = 0): ListsState['lists'] {
  const result: ListsState['lists'] = {};
  for (let index = 0; index < count + removed; index += 1) {
    const id = `c_${index}`;
    result[id] = {id, name: index < count ? `List ${index}` : 'Removed list', createdAt: index + 1, updatedAt: index + 1, removedAt: index < count ? 0 : index + 2, items: {}};
  }
  return result;
}

test('the hundredth live list blocks creation with the maximum copy', () => {
  const env = libraryMocks();
  seed(env.kv, 'v2.library.lists', {lists: listsOf(100), clearedAt: 0});
  const lists = env.load<ListsModule>(LISTS);
  assert.deepEqual(lists.createList('One more'), {ok: false, reason: 'max'});
  assert.deepEqual(messages(env.showSnackbar), ["You've reached the maximum of 100 lists."]);
});

test('two hundred list records block creation with the list limit copy', () => {
  const env = libraryMocks();
  seed(env.kv, 'v2.library.lists', {lists: listsOf(50, 150), clearedAt: 0});
  const lists = env.load<ListsModule>(LISTS);
  assert.deepEqual(lists.createList('One more'), {ok: false, reason: 'max'});
  assert.deepEqual(messages(env.showSnackbar), ["You've reached the list limit."]);
});

test('two thousand listed titles block another item with the list limit copy', () => {
  const env = libraryMocks();
  const items: UserList['items'] = {};
  for (let index = 1; index <= 2000; index += 1) items[`movie:${index}`] = {at: index, value: true, snapshot: snapshot('T')};
  seed(env.kv, 'v2.library.lists', {lists: {c_big: {id: 'c_big', name: 'Big', createdAt: 1, updatedAt: 1, removedAt: 0, items}}, clearedAt: 0});
  const lists = env.load<ListsModule>(LISTS);
  lists.setListItem('c_big', 'movie:5000', snapshot('Extra'), true);
  assert.deepEqual(messages(env.showSnackbar), ["You've reached the list limit."]);
  lists.setListItem('c_big', 'movie:1', snapshot('T'), false);
  lists.setListItem('c_big', 'movie:5000', snapshot('Extra'), true);
  const state = stored<ListsState>(env.kv, 'v2.library.lists')!.state;
  assert.equal(state.lists.c_big.items['movie:5000']!.value, true);
  assert.equal(state.lists.c_big.items['movie:1']!.value, false);
});

test('deleting a list keeps a minimal record and undo recreates it with its titles in order', () => {
  const env = libraryMocks();
  const lists = env.load<ListsModule>(LISTS);
  const {list} = lists.createList('Weekend') as Extract<ListResult, {ok: true}>;
  lists.setListItem(list.id, 'movie:1', snapshot('First'), true);
  env.clock.clock.time += 10;
  lists.setListItem(list.id, 'movie:2', snapshot('Second'), true);
  const removed = lists.removeList(list.id)!;
  assert.equal(Object.keys(removed.items).length, 2);
  const tomb = stored<ListsState>(env.kv, 'v2.library.lists')!.state.lists[list.id];
  assert.deepEqual([tomb.name, Object.keys(tomb.items).length, tomb.removedAt > 0], ['Removed list', 0, true]);
  lists.restoreList(removed);
  const state = stored<ListsState>(env.kv, 'v2.library.lists')!.state;
  const revived = Object.values(state.lists).find((item) => item.removedAt === 0)!;
  assert.notEqual(revived.id, list.id);
  assert.equal(revived.name, 'Weekend');
  assert.ok(revived.items['movie:2']!.at > revived.items['movie:1']!.at);
});

test('recent rolls at 500 titles and writes tombstones for the ones it drops', () => {
  const env = libraryMocks();
  const recent = env.load<RecentModule>(RECENT);
  for (let index = 1; index <= 501; index += 1) {
    env.clock.clock.time += 1000;
    recent.recordView(`movie:${index}`, snapshot(`Title ${index}`));
  }
  const state = stored<RecentState>(env.kv, 'v2.library.recent')!.state;
  assert.equal(Object.keys(state.entries).length, 500);
  assert.equal(state.entries['movie:1'], undefined);
  assert.ok(state.removed['movie:1']! > 0);
  assert.deepEqual(env.showSnackbar.calls, []);
});

test('recent trims its oldest titles to stay inside the 150,000-byte budget', () => {
  const env = libraryMocks();
  const recent = env.load<RecentModule>(RECENT);
  const long = (index: number) => ({title: `${index} ${'x'.repeat(290)}`, year: 2020, posterPath: null, slug: ''});
  for (let index = 1; index <= 500; index += 1) {
    env.clock.clock.time += 1000;
    recent.recordView(`movie:${index}`, long(index));
  }
  const text = env.kv.data.get('v2.library.recent');
  const state: RecentState = JSON.parse(text!).d.state;
  const payload = JSON.stringify({clearedAt: state.clearedAt, entries: state.entries, removed: state.removed, v: 1});
  assert.ok(Buffer.byteLength(payload) <= 150_000);
  assert.ok(Object.keys(state.entries).length < 500);
  assert.ok(state.entries['movie:500']);
});

test('paused history records nothing and clear can be undone', () => {
  const paused = libraryMocks({preferences: {recentPaused: true}});
  paused.load<RecentModule>(RECENT).recordView('movie:1', snapshot('Ignored'));
  assert.equal(paused.kv.data.has('v2.library.recent'), false);
  const env = libraryMocks();
  const recent = env.load<RecentModule>(RECENT);
  recent.recordView('movie:1', snapshot('One'));
  env.clock.clock.time += 5;
  recent.recordView('movie:2', snapshot('Two'));
  const previous = recent.clearRecent();
  assert.deepEqual(Object.keys(stored<RecentState>(env.kv, 'v2.library.recent')!.state.entries), []);
  recent.restoreRecentState(previous);
  const state = stored<RecentState>(env.kv, 'v2.library.recent')!.state;
  assert.deepEqual(Object.keys(state.entries).sort(), ['movie:1', 'movie:2']);
  assert.ok(state.entries['movie:2']!.viewedAt > state.entries['movie:1']!.viewedAt);
  assert.ok(state.entries['movie:1']!.viewedAt > state.clearedAt);
  const removed = recent.removeRecent('movie:1')!;
  recent.restoreRecent('movie:1', removed);
  assert.ok(stored<RecentState>(env.kv, 'v2.library.recent')!.state.entries['movie:1']);
});

test('sync access applies clean merges without a revision and dirty ones with one, and reset empties', () => {
  const env = libraryMocks();
  const {diaryStore} = env.load<typeof import('@/features/library/stores/diaryStore')>(STORES.diary);
  const before = diaryStore.access.read().rev;
  diaryStore.access.apply({entries: {}, clearedAt: 5}, {dirty: false});
  assert.equal(diaryStore.access.read().rev, before);
  diaryStore.access.apply({entries: {}, clearedAt: 6}, {dirty: true});
  assert.equal(diaryStore.access.read().rev, before + 1);
  let notified = 0;
  const stop = diaryStore.access.subscribe(() => {
    notified += 1;
  });
  diaryStore.access.reset();
  stop();
  assert.equal(notified, 1);
  assert.deepEqual(diaryStore.access.read().state, {entries: {}, clearedAt: 0});
  assert.equal(stored<DiaryState>(env.kv, 'v2.library.diary')!.rev, before + 2);
});

test('a store reads its persisted value back on the next start', () => {
  const kv = memoryKv();
  const first = libraryMocks({kv});
  first.load<ListsModule>(LISTS).createList('Kept');
  const second = libraryMocks({kv});
  const {listsStore, liveUserLists} = second.load<typeof import('@/features/library/stores/listsStore')>(STORES.lists);
  assert.deepEqual(liveUserLists(listsStore.state()).map((list) => list.name), ['Kept']);
  assert.equal(listsStore.access.read().rev, 1);
});

const MATRIX_POSTER = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/medium-cover.jpg';
const MATRIX_BACKDROP = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/background.jpg';
const VIEWED: TitleSnapshot = {title: 'The Matrix', year: 1999, posterPath: MATRIX_POSTER, slug: 'the-matrix', backdropPath: MATRIX_BACKDROP, rating: 8.7, genres: ['Action', 'Sci-Fi']};

function seedEverywhere(kv: MemoryKv, saved: TitleSnapshot): void {
  seed(kv, 'v2.library.watchlist', {entries: {'movie:603': {addedAt: 50, snapshot: saved}, 'movie:604': {addedAt: 40, snapshot: snapshot('Other')}}, removed: {}});
  seed(kv, 'v2.library.lists', {lists: {c_fav: {id: 'c_fav', name: 'Favourites', createdAt: 1, updatedAt: 1, removedAt: 0, items: {
    'movie:603': {at: 60, value: true, snapshot: saved},
  }}, c_gone: {id: 'c_gone', name: 'Removed list', createdAt: 1, updatedAt: 2, removedAt: 3, items: {}}}, clearedAt: 0});
  const entry = {key: 'movie:603', snapshot: saved, watchedOn: '2026-11-20', rating: 9, note: '', rewatch: false, createdAt: 70, updatedAt: 70, deletedAt: 0};
  seed(kv, 'v2.library.diary', {entries: {
    d_1: {...entry, id: 'd_1'},
    d_2: {...entry, id: 'd_2', rewatch: true, createdAt: 80, updatedAt: 80},
    d_3: {...entry, id: 'd_3', snapshot: {title: 'Removed entry', year: null, posterPath: null, slug: ''}, deletedAt: 90, updatedAt: 90},
  }, clearedAt: 0});
  seed(kv, 'v2.library.recent', {entries: {'movie:603': {viewedAt: 100, snapshot: saved}}, removed: {}, clearedAt: 0});
}

test('viewing a title fills the facts its saved copies lack in every section, without new stamps', () => {
  const env = libraryMocks();
  const saved = {title: 'The Matrix', year: 1999, posterPath: null, slug: ''};
  seedEverywhere(env.kv, saved);
  env.load<BackfillModule>(BACKFILL).backfillSnapshot('movie:603', VIEWED);
  const watchlist = stored<WatchlistState>(env.kv, 'v2.library.watchlist')!;
  assert.equal(watchlist.rev, 2);
  assert.deepEqual(watchlist.state.entries['movie:603'], {addedAt: 50, snapshot: VIEWED});
  assert.deepEqual(watchlist.state.entries['movie:604'], {addedAt: 40, snapshot: snapshot('Other')});
  const lists = stored<ListsState>(env.kv, 'v2.library.lists')!;
  assert.deepEqual(lists.state.lists.c_fav.items['movie:603'], {at: 60, value: true, snapshot: VIEWED});
  assert.deepEqual(lists.state.lists.c_gone.items, {});
  const diary = stored<DiaryState>(env.kv, 'v2.library.diary')!.state.entries;
  assert.deepEqual([diary.d_1.snapshot, diary.d_1.updatedAt], [VIEWED, 70]);
  assert.deepEqual([diary.d_2.snapshot, diary.d_2.updatedAt], [VIEWED, 80]);
  assert.equal(diary.d_3.snapshot.title, 'Removed entry');
  assert.deepEqual(stored<RecentState>(env.kv, 'v2.library.recent')!.state.entries['movie:603'], {viewedAt: 100, snapshot: VIEWED});
});

test('a fill keeps the values a saved copy already has and writes nothing when there is nothing left to fill', () => {
  const env = libraryMocks();
  const saved = {title: 'The Matrix', year: 1999, posterPath: null, slug: 'matrix', rating: 8.1};
  seedEverywhere(env.kv, saved);
  const {backfillSnapshot} = env.load<BackfillModule>(BACKFILL);
  backfillSnapshot('movie:603', VIEWED);
  const expected = {...VIEWED, slug: 'matrix', rating: 8.1};
  assert.deepEqual(stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state.entries['movie:603']!.snapshot, expected);
  const writes = env.kv.writes.length;
  backfillSnapshot('movie:603', VIEWED);
  backfillSnapshot('movie:603', {title: 'Another title', year: 2003, posterPath: null, slug: 'another', rating: 2, genres: ['Drama']});
  backfillSnapshot('movie:999', VIEWED);
  assert.equal(env.kv.writes.length, writes);
  assert.deepEqual(stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state.entries['movie:603']!.snapshot, expected);
  assert.equal(stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.rev, 2);
});

test('a fill that would take a section past its byte budget is skipped, and a smaller fill still applies within it', () => {
  const env = libraryMocks();
  const {encode} = env.load<typeof import('@/core/domain/sync/watchlist')>('src/core/domain/sync/watchlist.ts');
  const entries: WatchlistState['entries'] = {'movie:603': {addedAt: 1, snapshot: {title: 'Title unavailable', year: null, posterPath: null, slug: ''}}};
  for (let index = 1; Buffer.byteLength(encode({entries, removed: {}})) < 400_000 - 400; index += 1) {
    entries[`movie:${10_000 + index}`] = {addedAt: 10 + index, snapshot: {title: 'T'.repeat(290), year: 2020, posterPath: null, slug: ''}};
  }
  seed(env.kv, 'v2.library.watchlist', {entries, removed: {}});
  const {backfillSnapshot} = env.load<BackfillModule>(BACKFILL);
  backfillSnapshot('movie:603', {...VIEWED, title: 'M'.repeat(300), slug: 's'.repeat(200)});
  assert.deepEqual(stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state.entries['movie:603']!.snapshot, entries['movie:603']!.snapshot);
  backfillSnapshot('movie:603', {title: 'Title unavailable', year: null, posterPath: null, slug: '', rating: 8.7, genres: ['Action']});
  const filled = stored<WatchlistState>(env.kv, 'v2.library.watchlist')!.state;
  assert.deepEqual(filled.entries['movie:603']!.snapshot, {title: 'Title unavailable', year: null, posterPath: null, slug: '', rating: 8.7, genres: ['Action']});
  assert.ok(Buffer.byteLength(encode(filled)) <= 400_000);
});
