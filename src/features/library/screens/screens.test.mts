import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {EntryKey} from '@/core/domain/keys';
import type {DiaryEntry, DiaryState, ListsState, RecentState, UserList} from '@/core/domain/library';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {Revisioned} from '@/core/storage/keys';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';
import {React, act, cleanup, currentSnackbar, libraryUi, modalTitled, pressNamed, pressablesNamed, textsOf} from '../testing/ui.mts';
import type {LibraryUi} from '../testing/ui.mts';
import {FIXED_NOW, memoryKv, snapshot} from '../testing/library.mts';
import type {MemoryKv} from '../testing/library.mts';

type EntryCard = Extract<MediaCardItem, {kind: 'entry'}>;

const KEYS = {
  watchlist: 'v2.library.watchlist',
  diary: 'v2.library.diary',
  lists: 'v2.library.lists',
  recent: 'v2.library.recent',
  libraryUi: 'v2.ui.library',
};

afterEach(cleanup);

function seed(kv: MemoryKv, key: string, state: unknown, rev = 1): void {
  kv.data.set(key, JSON.stringify({v: 1, d: {rev, state}}));
}

function stored<State>(kv: MemoryKv, key: string): Revisioned<State> | null {
  const text = kv.data.get(key);
  return text === undefined ? null : JSON.parse(text).d;
}

function listsState(count: number, start = 1, items: UserList['items'] = {}): ListsState {
  const lists: Record<string, UserList> = {};
  for (let index = start; index < start + count; index += 1) {
    lists[`l_${index}`] = {id: `l_${index}`, name: `List ${index}`, createdAt: index, updatedAt: index, removedAt: 0, items: index === start ? items : {}};
  }
  return {lists, clearedAt: 0};
}

function diaryEntry(id: string, key: EntryKey, title: string, watchedOn: string | null, extra: Partial<DiaryEntry> = {}): DiaryEntry {
  return {id, key, snapshot: snapshot(title), watchedOn, rating: null, note: '', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0, ...extra};
}

function diaryState(entries: DiaryEntry[]): DiaryState {
  return {entries: Object.fromEntries(entries.map((entry) => [entry.id, entry])), clearedAt: 0};
}

function grid(root: TestInstance): TestInstance {
  return root.findAll((node) => node.type === 'FlatList')[0];
}

function pressAction(view: RenderResult, sheetTitle: string, label: string): void {
  const sheet = modalTitled(view.root, sheetTitle);
  assert.ok(sheet, `sheet ${sheetTitle} is open`);
  pressNamed(sheet, label);
}

function openQuickActions(view: RenderResult, title: string): void {
  const card = view.root.findAll((node) => node.type === 'Pressable' && node.props.onLongPress && String(node.props['aria-label'] ?? '').startsWith(title))[0];
  assert.ok(card, `card for ${title}`);
  act(() => card.props.onLongPress());
}

function undoSnackbar(env: LibraryUi): void {
  const current = currentSnackbar(env);
  assert.ok(current?.action, 'snackbar has an action');
  act(() => current.action!.onPress());
}

test('a free user with three lists gets the list_limit paywall from New list, and no name sheet opens', () => {
  const kv = memoryKv();
  seed(kv, KEYS.lists, listsState(3));
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.ListsScreen));
  assert.ok(textsOf(view.root).includes('3 of 3 free lists'));
  pressNamed(view.root, 'New list');
  assert.deepEqual(env.openPaywall.calls, [['list_limit']]);
  assert.equal(modalTitled(view.root, 'New list'), null);
  assert.equal(stored<ListsState>(kv, KEYS.lists)!.state.lists.l_4, undefined);
});

test('under the limit New list names and creates a list and records list_create', () => {
  const kv = memoryKv();
  seed(kv, KEYS.lists, listsState(2));
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.ListsScreen));
  pressNamed(view.root, 'New list');
  assert.equal(env.openPaywall.calls.length, 0);
  const sheet = modalTitled(view.root, 'New list');
  assert.ok(sheet);
  const input = sheet.findAll((node) => node.type === 'TextInput')[0];
  assert.equal(input.props.maxLength, 60);
  act(() => input.props.onChangeText('list 1'));
  assert.ok(textsOf(modalTitled(view.root, 'New list')!).includes('You already have a list called “List 1”.'));
  act(() => modalTitled(view.root, 'New list')!.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('Date night'));
  pressNamed(modalTitled(view.root, 'New list')!, 'Create');
  const names = Object.values(stored<ListsState>(kv, KEYS.lists)!.state.lists).map((list) => list.name);
  assert.ok(names.includes('Date night'));
  assert.deepEqual(env.track.calls.map(([event]) => event), [{name: 'list_create', params: {list_count: 3, plus: 0}}]);
  assert.ok(textsOf(view.root).includes('Date night'));
});

test('Plus members create past three lists, unknown status waits for ensureKnown, and 100 lists stop everyone', async () => {
  const kv = memoryKv();
  seed(kv, KEYS.lists, listsState(3));
  const plus = libraryUi({kv, plus: 'plus'});
  const plusView = plus.mount(React.createElement(plus.lib.ListsScreen));
  assert.equal(textsOf(plusView.root).includes('3 of 3 free lists'), false);
  pressNamed(plusView.root, 'New list');
  assert.equal(plus.openPaywall.calls.length, 0);
  assert.ok(modalTitled(plusView.root, 'New list'));

  const unknown = libraryUi({kv, plus: 'unknown'});
  const unknownView = unknown.mount(React.createElement(unknown.lib.ListsScreen));
  pressNamed(unknownView.root, 'New list');
  assert.equal(unknown.openPaywall.calls.length, 0);
  await act(async () => {
    await Promise.resolve();
  });
  assert.equal(unknown.ensureKnown.calls.length, 1);
  assert.deepEqual(unknown.openPaywall.calls, [['list_limit']]);

  const full = memoryKv();
  seed(full, KEYS.lists, listsState(100));
  const max = libraryUi({kv: full, plus: 'plus'});
  const maxView = max.mount(React.createElement(max.lib.ListsScreen));
  pressNamed(maxView.root, 'New list');
  assert.equal(currentSnackbar(max)!.message, "You've reached the maximum of 100 lists.");
  assert.equal(max.openPaywall.calls.length, 0);
});

test('the lists screen shows each list with its count and an empty state when there are none', () => {
  const kv = memoryKv();
  seed(kv, KEYS.lists, listsState(1, 1, {'movie:603': {at: 5, value: true, snapshot: snapshot('The Matrix', 1999)}}));
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.ListsScreen));
  assert.ok(textsOf(view.root).includes('List 1'));
  assert.ok(textsOf(view.root).includes('1 title'));
  pressNamed(view.root, 'List 1');
  assert.deepEqual(env.router.push.calls.at(-1), ['/list/l_1']);

  const empty = libraryUi();
  const emptyView = empty.mount(React.createElement(empty.lib.ListsScreen));
  assert.ok(textsOf(emptyView.root).includes('No lists yet'));
  assert.ok(textsOf(emptyView.root).includes('Group titles your way: date night, comfort shows, best of 2026.'));
});

test('the watchlist header counts titles, filters by type, and offers Clear filters when nothing matches', () => {
  const kv = memoryKv();
  seed(kv, KEYS.watchlist, {entries: {'movie:603': {addedAt: 2, snapshot: snapshot('The Matrix', 1999)}, 'movie:550': {addedAt: 1, snapshot: snapshot('Fight Club', 1999)}}, removed: {}});
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.WatchlistScreen));
  assert.ok(textsOf(view.root).includes('2 titles'));
  assert.equal(grid(view.root).props.data.length, 2);
  pressNamed(view.root, 'TV shows');
  assert.equal(grid(view.root).props.data.length, 0);
  assert.ok(textsOf(view.root).includes('Nothing matches these filters'));
  pressNamed(view.root, 'Clear filters');
  assert.equal(grid(view.root).props.data.length, 2);
  pressNamed(view.root, 'Sort: Recently added');
  pressAction(view, 'Sort by', 'Title A–Z');
  assert.deepEqual(grid(view.root).props.data.map((item: EntryCard) => item.snapshot.title), ['Fight Club', 'The Matrix']);
});

test('an empty watchlist explains itself and links to popular titles', () => {
  const env = libraryUi();
  const view = env.mount(React.createElement(env.lib.WatchlistScreen));
  assert.ok(textsOf(view.root).includes('Your watchlist is empty'));
  assert.ok(textsOf(view.root).includes("Save movies and shows you want to watch. You'll see where to stream them here."));
  pressNamed(view.root, 'Browse popular movies');
  assert.deepEqual(env.router.push.calls.at(-1), ['/search?sort=download_count']);
});

test('watchlist quick actions remove with an undo, mark watched, and share', async () => {
  const kv = memoryKv();
  seed(kv, KEYS.watchlist, {entries: {'movie:603': {addedAt: 2, snapshot: snapshot('The Matrix', 1999)}}, removed: {}});
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.WatchlistScreen));
  openQuickActions(view, 'The Matrix');
  const sheet = modalTitled(view.root, 'The Matrix');
  assert.deepEqual(textsOf(sheet!).filter((text) => ['Mark watched', 'Add to list…', 'Remove from Watchlist', 'Share'].includes(text)), ['Mark watched', 'Add to list…', 'Remove from Watchlist', 'Share']);
  pressNamed(sheet!, 'Remove from Watchlist');
  assert.equal(currentSnackbar(env)!.message, 'Removed from Watchlist');
  assert.equal(currentSnackbar(env)!.action!.label, 'Undo');
  assert.equal(grid(view.root).props.data.length, 0);
  assert.deepEqual(env.track.calls.map(([event]) => event.name), ['watchlist_remove']);
  undoSnackbar(env);
  assert.equal(grid(view.root).props.data.length, 1);

  openQuickActions(view, 'The Matrix');
  pressNamed(modalTitled(view.root, 'The Matrix')!, 'Mark watched');
  assert.equal(currentSnackbar(env)!.message, 'Marked as watched');
  assert.equal(currentSnackbar(env)!.action!.label, 'Add details');
  assert.ok(view.root.findAll((node) => node.type === 'FlatList')[0]);
  assert.ok(Object.values(stored<DiaryState>(kv, KEYS.diary)!.state.entries).some((entry) => entry.key === 'movie:603'));

  openQuickActions(view, 'The Matrix');
  assert.ok(textsOf(modalTitled(view.root, 'The Matrix')!).includes('Remove from watched'));
  pressNamed(modalTitled(view.root, 'The Matrix')!, 'Share');
  await act(async () => {
    await Promise.resolve();
  });
  assert.equal(env.shareLink.calls.length, 1);
  const {APP_NAME} = env.kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  assert.equal(env.shareLink.calls[0][0].message, `The Matrix (1999) on ${APP_NAME}`);
  assert.match(env.shareLink.calls[0][0].url, /\/title\/movie\/603$/);
});

test('the diary groups entries by month and the teaser card opens the insights paywall', () => {
  const year = new Date(FIXED_NOW).getFullYear();
  const kv = memoryKv();
  seed(kv, KEYS.diary, diaryState([
    diaryEntry('d_1', 'movie:603', 'The Matrix', `${year}-03-12`, {rating: 7, rewatch: true, note: 'Whoa\nsecond line'}),
    diaryEntry('d_2', 'movie:550', 'Fight Club', `${year}-02-01`),
    diaryEntry('d_3', 'movie:42', 'Undated Title', null),
  ]));
  const env = libraryUi({kv, pathname: '/library/watched'});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  const texts = textsOf(view.root);
  assert.ok(texts.includes(`March ${year}`));
  assert.ok(texts.includes(`February ${year}`));
  assert.ok(texts.includes('Date unknown'));
  assert.ok(texts.includes('Watched 12 Mar'));
  assert.ok(texts.includes('Whoa'));
  assert.ok(texts.includes('Rewatch'));
  assert.equal(view.root.findAll((node) => node.props['aria-label'] === 'Rated 3½ out of 5' && node.props.role === 'img').length, 1);
  assert.ok(texts.includes(`You've logged 2 titles in ${year}`));
  assert.ok(texts.includes('Unlock your year in review with Plus'));
  pressNamed(view.root, 'See Plus');
  assert.deepEqual(env.openPaywall.calls, [['insights']]);
});

test('diary quick actions delete an entry with an undo', () => {
  const kv = memoryKv();
  seed(kv, KEYS.diary, diaryState([diaryEntry('d_1', 'movie:603', 'The Matrix', '2025-03-12')]));
  const env = libraryUi({kv, pathname: '/library/watched'});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  pressNamed(view.root, 'More actions for The Matrix');
  pressNamed(modalTitled(view.root, 'The Matrix')!, 'Delete entry');
  assert.equal(currentSnackbar(env)!.message, 'Entry deleted');
  assert.equal(textsOf(view.root).includes('Watched 12 Mar'), false);
  undoSnackbar(env);
  assert.ok(textsOf(view.root).includes('Watched 12 Mar'));
});

test('an empty diary shows its empty state and no insights card', () => {
  const env = libraryUi({pathname: '/library/watched'});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  assert.ok(textsOf(view.root).includes('No watches logged yet'));
  assert.ok(textsOf(view.root).includes('Mark titles as watched to build your diary.'));
  assert.equal(textsOf(view.root).some((text) => text.startsWith("You've logged")), false);
});

test('Plus members see the full card and insights view with month bars and a hidden table', () => {
  const year = new Date(FIXED_NOW).getFullYear();
  const kv = memoryKv();
  seed(kv, KEYS.diary, diaryState([
    diaryEntry('d_1', 'movie:603', 'The Matrix', `${year}-03-12`, {rating: 8}),
    diaryEntry('d_2', 'tv:1399', 'Game of Thrones', `${year}-03-14`),
  ]));
  const env = libraryUi({kv, plus: 'plus', pathname: '/library/watched'});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  assert.ok(textsOf(view.root).includes(`Your ${year} so far`));
  pressNamed(view.root, 'See insights');
  assert.deepEqual(env.setParams.calls.at(-1), [{view: 'insights', year: undefined, tab: undefined}]);

  const insights = libraryUi({kv, plus: 'plus', pathname: '/library/watched', params: {view: 'insights'}});
  const insightsView = insights.mount(React.createElement(insights.lib.DiaryScreen));
  const texts = textsOf(insightsView.root);
  for (const label of ['Titles watched', 'Hours watched', 'Average rating', 'Movies', 'TV shows', 'By month', 'Your highest rated']) assert.ok(texts.includes(label), label);
  assert.ok(texts.includes('March: 2 titles'));
  assert.ok(texts.includes('January: 0 titles'));
  assert.ok(texts.includes('★ 4.0'));
  assert.deepEqual(insights.track.calls.map(([event]) => event), [{name: 'insights_view', params: {plus: 1, period: 'year'}}]);
});

test('a highest rated card never shows the catalog rating its saved snapshot carries', () => {
  const year = new Date(FIXED_NOW).getFullYear();
  const kv = memoryKv();
  const saved = {...snapshot('The Matrix'), backdropPath: '/matrixbackdrop1.jpg', rating: 6.1, genres: ['Action', 'Sci-Fi']};
  seed(kv, KEYS.diary, diaryState([diaryEntry('d_1', 'movie:603', 'The Matrix', `${year}-03-12`, {rating: 10, snapshot: saved})]));
  const insights = libraryUi({kv, plus: 'plus', pathname: '/library/watched', params: {view: 'insights'}});
  const view = insights.mount(React.createElement(insights.lib.DiaryScreen));
  assert.ok(textsOf(view.root).includes('Your highest rated'));
  const cards = view.root.findAll((node) => node.type === 'Pressable' && String(node.props['aria-label'] ?? '').startsWith('The Matrix'));
  assert.equal(cards.length, 1);
  assert.equal(String(cards[0].props['aria-label']).includes('rated'), false);
  assert.equal(textsOf(view.root).includes('6.1'), false);
});

test('the insights teaser keeps the title count real and locks the rest, and an empty year says so', () => {
  const year = new Date(FIXED_NOW).getFullYear();
  const kv = memoryKv();
  seed(kv, KEYS.diary, diaryState([diaryEntry('d_1', 'movie:603', 'The Matrix', `${year}-03-12`)]));
  const env = libraryUi({kv, pathname: '/library/watched', params: {tab: 'insights'}});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  const texts = textsOf(view.root);
  assert.ok(texts.includes('Titles watched'));
  assert.ok(texts.includes('Hours watched · Plus'));
  assert.equal(texts.includes('By month'), false);
  pressNamed(view.root, 'See Plus');
  assert.deepEqual(env.openPaywall.calls, [['insights']]);
  assert.deepEqual(env.track.calls.map(([event]) => event), [{name: 'insights_view', params: {plus: 0, period: 'year'}}]);

  const empty = libraryUi({kv, pathname: '/library/watched', params: {view: 'insights', year: '1999'}});
  const emptyView = empty.mount(React.createElement(empty.lib.DiaryScreen));
  assert.ok(textsOf(emptyView.root).includes('No watches logged in 1999'));
});

test('with more than three diary years the insights year chip stays at the start of its row', () => {
  const kv = memoryKv();
  seed(kv, KEYS.diary, diaryState([
    diaryEntry('d_1', 'movie:603', 'The Matrix', '2026-03-12'),
    diaryEntry('d_2', 'movie:604', 'The Matrix Reloaded', '2025-03-12'),
    diaryEntry('d_3', 'movie:605', 'The Matrix Revolutions', '2024-03-12'),
    diaryEntry('d_4', 'movie:624860', 'The Matrix Resurrections', '2023-03-12'),
  ]));
  const env = libraryUi({kv, plus: 'plus', pathname: '/library/watched', params: {view: 'insights', year: '2026'}});
  const view = env.mount(React.createElement(env.lib.DiaryScreen));
  const [chip] = pressablesNamed(view.root, 'Year: 2026');
  assert.ok(chip);
  const flat = (node: TestInstance): Record<string, unknown> => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
  let holder = chip.parent;
  while (holder !== null && (holder.type !== 'View' || flat(holder).overflow === 'hidden')) holder = holder.parent;
  assert.equal(flat(holder!).alignItems, 'flex-start');
});

test('recent groups by day, removes with an undo, and shows the paused banner', () => {
  const kv = memoryKv();
  const now = FIXED_NOW;
  seed(kv, KEYS.recent, {entries: {'movie:603': {viewedAt: now, snapshot: snapshot('The Matrix', 1999)}, 'tv:1399': {viewedAt: now - 26 * 60 * 60 * 1000, snapshot: snapshot('Game of Thrones', 2011)}}, removed: {}, clearedAt: 0});
  const env = libraryUi({kv, pathname: '/library/recent', clock: {clock: {now: () => now, random: () => 0.5}, randomSuffix: () => 'abcdefghij', newRecordId: (prefix, stamp) => `${prefix}_${stamp}`}});
  const view = env.mount(React.createElement(env.lib.RecentScreen));
  assert.ok(textsOf(view.root).includes('Today'));
  pressNamed(view.root, 'Remove The Matrix from Recent');
  assert.equal(currentSnackbar(env)!.message, 'Removed from Recent');
  assert.equal(pressablesNamed(view.root, 'Remove The Matrix from Recent').length, 0);
  undoSnackbar(env);
  assert.equal(pressablesNamed(view.root, 'Remove The Matrix from Recent').length, 1);

  act(() => env.preferences.set((current) => ({...current, recentPaused: true})));
  assert.ok(textsOf(view.root).includes("History is paused. New titles you open won't be added."));
  pressNamed(view.root, 'Resume');
  assert.equal(env.preferences.get().recentPaused, false);

  const empty = libraryUi({pathname: '/library/recent'});
  const emptyView = empty.mount(React.createElement(empty.lib.RecentScreen));
  assert.ok(textsOf(emptyView.root).includes('Nothing here yet'));
  assert.ok(textsOf(emptyView.root).includes('Titles you open will show up here.'));
});

test('the shell marks the current section, toggles library search, and adds history controls on Recent', () => {
  const kv = memoryKv();
  seed(kv, KEYS.recent, {entries: {'movie:603': {viewedAt: 5, snapshot: snapshot('The Matrix', 1999)}}, removed: {}, clearedAt: 0});
  const env = libraryUi({kv, pathname: '/library/recent'});
  const view = env.mount(React.createElement(env.lib.LibraryShell));
  const tabs = view.root.findAll((node) => node.type === 'Pressable' && node.props.role === 'tab');
  assert.deepEqual(tabs.map((tab) => [textsOf(tab)[0], tab.props['aria-selected']]), [['Watchlist', false], ['Watched', false], ['Lists', false], ['Recent', true]]);
  const [scroller] = view.root.findAll((node) => node.type === 'ScrollView' && node.props.role === 'tablist');
  assert.equal(scroller.props['aria-label'], 'Library sections');
  const outer = env.kit.rn.StyleSheet.flatten(scroller.props.style) as Record<string, unknown>;
  assert.deepEqual(['justifyContent', 'alignItems'].filter((prop) => outer[prop] !== undefined), []);
  assert.equal((env.kit.rn.StyleSheet.flatten(scroller.props.contentContainerStyle) as Record<string, unknown>).flexDirection, 'row');
  pressNamed(view.root, 'Search your library');
  assert.equal(view.root.findAll((node) => node.type === 'TextInput').length, 1);
  act(() => view.root.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('matrix'));
  assert.deepEqual(env.lib.librarySearchStore.get(), {open: true, query: 'matrix'});
  pressNamed(view.root, 'More options');
  pressAction(view, 'Library', 'Pause history');
  assert.equal(env.preferences.get().recentPaused, true);
  pressNamed(view.root, 'More options');
  pressAction(view, 'Library', 'Clear history');
  assert.equal(currentSnackbar(env)!.message, 'History cleared');
  assert.deepEqual(Object.keys(stored<RecentState>(kv, KEYS.recent)!.state.entries), []);
  undoSnackbar(env);
  assert.deepEqual(Object.keys(stored<RecentState>(kv, KEYS.recent)!.state.entries), ['movie:603']);
});

test('signed-out users with sign-in available see a dismissible sign-in row that stays hidden', () => {
  const kv = memoryKv();
  const env = libraryUi({kv, session: {available: true}});
  const view = env.mount(React.createElement(env.lib.WatchlistScreen));
  assert.ok(textsOf(view.root).includes('Sign in to sync your library across devices'));
  pressNamed(view.root, 'Sign in to sync your library across devices');
  assert.deepEqual(env.router.push.calls.at(-1), ['/you']);
  pressNamed(view.root, 'Hide sign-in suggestion');
  assert.equal(textsOf(view.root).includes('Sign in to sync your library across devices'), false);
  assert.deepEqual(JSON.parse(kv.data.get(KEYS.libraryUi)!).d, {signInRowHidden: true});

  const unavailable = libraryUi();
  const unavailableView = unavailable.mount(React.createElement(unavailable.lib.WatchlistScreen));
  assert.equal(textsOf(unavailableView.root).includes('Sign in to sync your library across devices'), false);
});

test('list detail removes titles with an undo, renames, and deletes with an undo after going back', () => {
  const kv = memoryKv();
  seed(kv, KEYS.lists, listsState(1, 1, {'movie:603': {at: 5, value: true, snapshot: snapshot('The Matrix', 1999)}}));
  const env = libraryUi({kv, pathname: '/list/l_1', params: {id: 'l_1'}});
  const view = env.mount(React.createElement(env.lib.ListScreen));
  assert.ok(textsOf(view.root).includes('1 title'));
  openQuickActions(view, 'The Matrix');
  pressNamed(modalTitled(view.root, 'The Matrix')!, 'Remove from List 1');
  assert.equal(currentSnackbar(env)!.message, 'Removed from List 1');
  assert.ok(textsOf(view.root).includes('This list is empty'));
  undoSnackbar(env);
  assert.equal(grid(view.root).props.data.length, 1);

  pressNamed(view.root, 'More options');
  pressAction(view, 'List 1', 'Rename list');
  const sheet = modalTitled(view.root, 'Rename list');
  act(() => sheet!.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('Comfort shows'));
  pressNamed(modalTitled(view.root, 'Rename list')!, 'Save');
  assert.equal(stored<ListsState>(kv, KEYS.lists)!.state.lists.l_1.name, 'Comfort shows');

  pressNamed(view.root, 'More options');
  pressAction(view, 'Comfort shows', 'Delete list');
  assert.equal(env.router.back.calls.length, 1);
  assert.equal(currentSnackbar(env)!.message, 'List deleted');
  undoSnackbar(env);
  const live = Object.values(stored<ListsState>(kv, KEYS.lists)!.state.lists).filter((list) => list.removedAt === 0);
  assert.deepEqual(live.map((list) => [list.name, Object.keys(list.items)]), [['Comfort shows', ['movie:603']]]);
});

test('a missing list explains itself and links back to the lists', () => {
  const env = libraryUi({pathname: '/list/l_9', params: {id: 'l_9'}});
  const view = env.mount(React.createElement(env.lib.ListScreen));
  assert.ok(textsOf(view.root).includes("This list isn't here"));
  pressNamed(view.root, 'Go to your lists');
  assert.deepEqual(env.router.push.calls.at(-1), ['/library/lists']);
});
