import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {DiaryEntry, DiaryState, ListsState, UserList} from '@/core/domain/library';
import type {Revisioned} from '@/core/storage/keys';
import type {LibraryTarget} from '@/features/library/target';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {React, act, cleanup, currentSnackbar, libraryUi, modalTitled, pressNamed, spy, textsOf} from '../testing/ui.mts';
import {memoryKv, snapshot} from '../testing/library.mts';
import type {MemoryKv} from '../testing/library.mts';

afterEach(cleanup);

const MATRIX: LibraryTarget = {key: 'movie:603', snapshot: snapshot('The Matrix', 1999)};

function seed(kv: MemoryKv, key: string, state: unknown, rev = 1): void {
  kv.data.set(key, JSON.stringify({v: 1, d: {rev, state}}));
}

function stored<State>(kv: MemoryKv, key: string): Revisioned<State> | null {
  const text = kv.data.get(key);
  return text === undefined ? null : JSON.parse(text).d;
}

function listsState(count: number): ListsState {
  const lists: Record<string, UserList> = {};
  for (let index = 1; index <= count; index += 1) lists[`l_${index}`] = {id: `l_${index}`, name: `List ${index}`, createdAt: index, updatedAt: index, removedAt: 0, items: {}};
  return {lists, clearedAt: 0};
}

function slider(root: TestInstance): TestInstance {
  return root.findAll((node) => node.type === 'View' && node.props.role === 'slider')[0];
}

function localIso(now: number, offsetDays = 0): string {
  const date = new Date(now);
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

test('StarRating sets half stars from the left half, full stars from the right, and exposes one adjustable control', () => {
  const env = libraryUi();
  const onChange = spy();
  const view = env.mount(React.createElement(env.lib.StarRating, {value: 7, onChange, label: 'Your rating'}));
  const control = slider(view.root);
  assert.equal(control.props.accessibilityRole, 'adjustable');
  assert.equal(control.props['aria-label'], 'Your rating');
  assert.equal(control.props['aria-valuemin'], 0);
  assert.equal(control.props['aria-valuemax'], 5);
  assert.equal(control.props['aria-valuenow'], 3.5);
  assert.equal(control.props['aria-valuetext'], '3½ stars');
  const glyphs = view.root.findAll((node) => node.type === 'Glyph').slice(0, 5).map((node) => [node.props.name, node.props.filled === true]);
  assert.deepEqual(glyphs.map(([name]) => name), ['star', 'star', 'star', 'star_half', 'star']);
  const stars = control.findAll((node) => node.type === 'Pressable');
  assert.equal(stars.length, 5);
  act(() => stars[1].props.onPress({nativeEvent: {locationX: 10}}));
  act(() => stars[4].props.onPress({nativeEvent: {locationX: 40}}));
  assert.deepEqual(onChange.calls, [[3], [10]]);
  act(() => control.props.onAccessibilityAction({nativeEvent: {actionName: 'increment'}}));
  act(() => control.props.onAccessibilityAction({nativeEvent: {actionName: 'decrement'}}));
  assert.deepEqual(onChange.calls.slice(2), [[8], [6]]);
  assert.ok(textsOf(view.root).includes('3½ stars'));
  pressNamed(view.root, 'Clear rating');
  assert.deepEqual(onChange.calls.at(-1), [null]);
});

test('StarRating keys follow the slider pattern on the web', () => {
  const env = libraryUi({kit: {web: true}, mocks: {'@/core/ui/environment': {IS_WEB: true}}});
  const onChange = spy();
  const view = env.mount(React.createElement(env.lib.StarRating, {value: null, onChange, label: 'Your rating'}));
  const control = slider(view.root);
  assert.equal(control.props.tabIndex, 0);
  assert.equal(control.props['aria-valuetext'], 'No rating');
  const press = (key: string) => act(() => control.props.onKeyDown({key, preventDefault: () => undefined}));
  press('ArrowRight');
  press('End');
  press('Home');
  press('Delete');
  press('a');
  assert.deepEqual(onChange.calls, [[1], [10], [1]]);
});

test('DatePickerSheet disables future days and commits the chosen day on Done', () => {
  const env = libraryUi();
  const onChange = spy();
  const onClose = spy();
  const today = localIso(env.clock.now());
  const view = env.mount(React.createElement(env.lib.DatePickerSheet, {open: true, value: today, onChange, onClose, max: today, min: '1900-01-01'}));
  const sheet = modalTitled(view.root, 'Date watched');
  assert.ok(sheet);
  const days = sheet.findAll((node) => node.type === 'Pressable' && node.props.role === 'button' && typeof node.props['aria-label'] === 'string' && /\d{4}/.test(node.props['aria-label']));
  const selected = days.filter((day) => day.props['aria-selected'] === true);
  assert.equal(selected.length, 1);
  const next = days.find((day) => day.props.disabled === true);
  const lastDay = Number(today.slice(8, 10)) === new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  if (!lastDay) assert.ok(next, 'a future day is disabled');
  const nextMonth = sheet.findAll((node) => node.type === 'Pressable' && node.props['aria-label'] === 'Next month')[0];
  assert.equal(nextMonth.props.disabled, true);
  pressNamed(sheet, 'Previous month');
  const earlier = modalTitled(view.root, 'Date watched')!.findAll((node) => node.type === 'Pressable' && node.props.role === 'button' && /\d{4}/.test(String(node.props['aria-label'])));
  act(() => earlier[0].props.onPress());
  pressNamed(modalTitled(view.root, 'Date watched')!, 'Done');
  assert.equal(onChange.calls.length, 1);
  assert.match(onChange.calls[0][0], /^\d{4}-\d{2}-01$/);
  assert.ok(onChange.calls[0][0] < today);
  assert.equal(onClose.calls.length, 1);
});

test('ListNameSheet keeps Create disabled until a new name is typed', () => {
  const kv = memoryKv();
  seed(kv, 'v2.library.lists', listsState(1));
  const env = libraryUi({kv});
  const onSubmit = spy(() => true);
  const onClose = spy();
  const view = env.mount(React.createElement(env.lib.ListNameSheet, {open: true, mode: 'create', onClose, onSubmit}));
  const create = () => modalTitled(view.root, 'New list')!.findAll((node) => node.type === 'Pressable' && textsOf(node).includes('Create'))[0];
  assert.equal(create().props.disabled, true);
  act(() => modalTitled(view.root, 'New list')!.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('  LIST 1 '));
  assert.ok(textsOf(view.root).includes('You already have a list called “List 1”.'));
  assert.equal(create().props.disabled, true);
  act(() => modalTitled(view.root, 'New list')!.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('  Comfort shows '));
  assert.equal(create().props.disabled, false);
  act(() => create().props.onPress());
  assert.deepEqual(onSubmit.calls, [['Comfort shows']]);
  assert.equal(onClose.calls.length, 1);
});

test('AddToListSheet applies checks at once and says which list was added on close', () => {
  const kv = memoryKv();
  seed(kv, 'v2.library.lists', listsState(2));
  const env = libraryUi({kv});
  const onClose = spy();
  const view = env.mount(React.createElement(env.lib.AddToListSheet, {open: true, onClose, target: MATRIX}));
  const sheet = modalTitled(view.root, 'Add to list');
  const row = (name: string) => modalTitled(view.root, 'Add to list')!.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox' && textsOf(node).includes(name))[0];
  assert.equal(row('List 1').props['aria-checked'], false);
  act(() => row('List 1').props.onPress());
  assert.equal(stored<ListsState>(kv, 'v2.library.lists')!.state.lists.l_1.items['movie:603']!.value, true);
  assert.equal(row('List 1').props['aria-checked'], true);
  assert.deepEqual(env.track.calls.map(([event]) => event), [{name: 'list_item_add', params: {content_type: 'movie'}}]);
  pressNamed(sheet!, 'Done');
  assert.equal(onClose.calls.length, 1);
  assert.equal(currentSnackbar(env)!.message, 'Added to List 1');

  act(() => row('List 1').props.onPress());
  act(() => row('List 2').props.onPress());
  act(() => row('List 1').props.onPress());
  pressNamed(modalTitled(view.root, 'Add to list')!, 'Done');
  assert.equal(currentSnackbar(env)!.message, 'Added to List 2');

  act(() => row('List 1').props.onPress());
  act(() => row('List 2').props.onPress());
  pressNamed(modalTitled(view.root, 'Add to list')!, 'Done');
  assert.equal(currentSnackbar(env)!.message, 'Lists updated');
});

test('AddToListSheet sends a free user at three lists to the list_limit paywall but keeps a fourth list usable', () => {
  const kv = memoryKv();
  seed(kv, 'v2.library.lists', listsState(4));
  const env = libraryUi({kv});
  const view = env.mount(React.createElement(env.lib.AddToListSheet, {open: true, onClose: spy(), target: MATRIX}));
  pressNamed(modalTitled(view.root, 'Add to list')!, 'New list');
  assert.deepEqual(env.openPaywall.calls, [['list_limit']]);
  assert.equal(modalTitled(view.root, 'New list'), null);
  const fourth = modalTitled(view.root, 'Add to list')!.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox' && textsOf(node).includes('List 4'))[0];
  act(() => fourth.props.onPress());
  assert.equal(stored<ListsState>(kv, 'v2.library.lists')!.state.lists.l_4.items['movie:603']!.value, true);
});

test('AddToListSheet creates a list under the limit and adds the title to it', () => {
  const env = libraryUi();
  const view = env.mount(React.createElement(env.lib.AddToListSheet, {open: true, onClose: spy(), target: MATRIX}));
  pressNamed(modalTitled(view.root, 'Add to list')!, 'New list');
  const naming = modalTitled(view.root, 'New list');
  assert.ok(naming);
  act(() => naming.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('Date night'));
  pressNamed(modalTitled(view.root, 'New list')!, 'Create');
  const [list] = Object.values(stored<ListsState>(env.kv, 'v2.library.lists')!.state.lists);
  assert.equal(list.name, 'Date night');
  assert.equal(list.items['movie:603']!.value, true);
  assert.deepEqual(env.track.calls.map(([event]) => event.name), ['list_create', 'list_item_add']);
});

test('DiarySheet logs a watch with its date, rating, rewatch and note, then confirms it', () => {
  const env = libraryUi();
  const onClose = spy();
  const view = env.mount(React.createElement(env.lib.DiarySheet, {open: true, onClose, target: MATRIX}));
  const sheet = () => modalTitled(view.root, 'Log a watch');
  assert.ok(sheet());
  assert.ok(textsOf(sheet()!).includes('The Matrix'));
  assert.ok(textsOf(sheet()!).includes('1999'));
  assert.ok(textsOf(sheet()!).includes('Tap a star. Tap its left half for a half star.'));
  pressNamed(sheet()!, 'Yesterday');
  const stars = slider(sheet()!).findAll((node) => node.type === 'Pressable');
  act(() => stars[3].props.onPress({nativeEvent: {locationX: 5}}));
  const rewatch = sheet()!.findAll((node) => node.type === 'Pressable' && node.props.role === 'switch')[0];
  act(() => rewatch.props.onPress());
  const note = sheet()!.findAll((node) => node.type === 'TextInput')[0];
  assert.equal(note.props.maxLength, 1000);
  act(() => note.props.onChangeText('Still great'));
  assert.ok(textsOf(sheet()!).includes('11/1000'));
  pressNamed(sheet()!, 'Save');
  const [entry] = Object.values(stored<DiaryState>(env.kv, 'v2.library.diary')!.state.entries);
  assert.deepEqual([entry.key, entry.watchedOn, entry.rating, entry.rewatch, entry.note], ['movie:603', localIso(env.clock.now(), -1), 7, true, 'Still great']);
  assert.equal(onClose.calls.length, 1);
  assert.equal(currentSnackbar(env)!.message, 'Saved to your diary');
  assert.deepEqual(env.track.calls.map(([event]) => event), [{name: 'watched_add', params: {content_type: 'movie', has_rating: 1, has_note: 1, rewatch: 1}}]);
});

test('DiarySheet asks before discarding changes and keeps editing on request', () => {
  const env = libraryUi();
  const onClose = spy();
  const view = env.mount(React.createElement(env.lib.DiarySheet, {open: true, onClose, target: MATRIX}));
  pressNamed(modalTitled(view.root, 'Log a watch')!, 'Cancel');
  assert.equal(onClose.calls.length, 1);
  act(() => modalTitled(view.root, 'Log a watch')!.findAll((node) => node.type === 'TextInput')[0].props.onChangeText('Hmm'));
  pressNamed(modalTitled(view.root, 'Log a watch')!, 'Cancel');
  const dialog = modalTitled(view.root, 'Discard changes?');
  assert.ok(dialog);
  assert.ok(textsOf(dialog).includes("Your rating and note won't be saved."));
  pressNamed(dialog, 'Keep editing');
  assert.equal(onClose.calls.length, 1);
  pressNamed(modalTitled(view.root, 'Log a watch')!, 'Cancel');
  pressNamed(modalTitled(view.root, 'Discard changes?')!, 'Discard');
  assert.equal(onClose.calls.length, 2);
});

test('DiarySheet edits an entry, offers another watch, and deletes with an undo', () => {
  const kv = memoryKv();
  const entry: DiaryEntry = {id: 'd_1', key: 'movie:603', snapshot: snapshot('The Matrix', 1999), watchedOn: '2020-05-04', rating: 6, note: 'Good', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0};
  seed(kv, 'v2.library.diary', {entries: {d_1: entry}, clearedAt: 0});
  const env = libraryUi({kv});
  const onClose = spy();
  const view = env.mount(React.createElement(env.lib.DiarySheet, {open: true, onClose, target: MATRIX, entryId: 'd_1'}));
  const sheet = () => modalTitled(view.root, 'Edit diary entry');
  assert.ok(sheet());
  const picked = sheet()!.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox' && node.props['aria-checked'] === true);
  assert.equal(picked.length, 1);
  assert.ok(textsOf(picked[0]).some((text) => text.includes('2020')));
  pressNamed(sheet()!, 'Log another watch');
  assert.ok(modalTitled(view.root, 'Log a watch'));
  const rewatch = modalTitled(view.root, 'Log a watch')!.findAll((node) => node.type === 'Pressable' && node.props.role === 'switch')[0];
  assert.equal(rewatch.props['aria-checked'], true);

  const editing = libraryUi({kv});
  const close = spy();
  const editView = editing.mount(React.createElement(editing.lib.DiarySheet, {open: true, onClose: close, target: MATRIX, entryId: 'd_1'}));
  pressNamed(modalTitled(editView.root, 'Edit diary entry')!, 'Delete entry');
  assert.equal(close.calls.length, 1);
  assert.equal(currentSnackbar(editing)!.message, 'Entry deleted');
  assert.notEqual(stored<DiaryState>(kv, 'v2.library.diary')!.state.entries.d_1.deletedAt, 0);
  act(() => currentSnackbar(editing)!.action!.onPress());
  assert.ok(Object.values(stored<DiaryState>(kv, 'v2.library.diary')!.state.entries).some((item) => item.deletedAt === 0 && item.note === 'Good'));
});

test('DiarySheet opens the date picker from Pick a date', () => {
  const env = libraryUi();
  const view = env.mount(React.createElement(env.lib.DiarySheet, {open: true, onClose: spy(), target: MATRIX}));
  pressNamed(modalTitled(view.root, 'Log a watch')!, 'Pick a date…');
  assert.ok(modalTitled(view.root, 'Date watched'));
});
