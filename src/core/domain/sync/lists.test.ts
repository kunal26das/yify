import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '../keys';
import type {ListItem, ListsState, UserList} from '../library';
import {LIMITS} from '../library';
import {decode, empty, encode, isValidListName, liveItems, liveLists, merge, normalize, prune, REMOVED_LIST_NAME} from './lists';

const DAY = 24 * 60 * 60 * 1000;

function item(at: number, value = true, title = 'Title'): ListItem {
  return {at, value, snapshot: {title, year: null, posterPath: null, slug: ''}};
}

function list(id: string, extra: Partial<UserList> = {}): UserList {
  return {id, name: 'Favorites', createdAt: 10, updatedAt: 10, removedAt: 0, items: {}, ...extra};
}

function lists(...values: UserList[]): ListsState {
  return {lists: Object.fromEntries(values.map((value) => [value.id, value])), clearedAt: 0};
}

function contains(state: ListsState, id: string, key: EntryKey): boolean {
  const target = state.lists[id];
  return target !== undefined && target.removedAt === 0 && target.items[key]?.value === true;
}

test('independent item and rename edits merge without replacing each other', () => {
  const a = lists(list('fav', {items: {'movie:1': item(21)}}));
  const b = lists(list('fav', {name: 'Weekend', updatedAt: 23, items: {'movie:2': item(22)}}));
  const merged = merge(a, b);
  assert.equal(contains(merged, 'fav', 'movie:1'), true);
  assert.equal(contains(merged, 'fav', 'movie:2'), true);
  assert.deepEqual(liveLists(merged).map((value) => value.name), ['Weekend']);
  assert.equal(encode(merged), encode(merge(b, a)));
});

test('an explicit removal of a title beats an older offline copy and a tie prefers the removal', () => {
  const a = lists(list('fav', {items: {'movie:1': item(20)}}));
  const b = lists(list('fav', {items: {'movie:1': item(21, false)}}));
  assert.equal(contains(merge(a, b), 'fav', 'movie:1'), false);
  const tie = lists(list('fav', {items: {'movie:1': item(20, false)}}));
  assert.equal(contains(merge(a, tie), 'fav', 'movie:1'), false);
  assert.equal(contains(merge(tie, a), 'fav', 'movie:1'), false);
});

test('equal rename stamps pick one deterministic name', () => {
  const a = lists(list('fav', {name: 'Alpha', updatedAt: 30}));
  const b = lists(list('fav', {name: 'Zulu', updatedAt: 30}));
  assert.equal(merge(a, b).lists.fav.name, 'Zulu');
  assert.equal(encode(merge(a, b)), encode(merge(b, a)));
});

test('deleting a list wins over an offline rename or item edit and keeps only a minimal record', () => {
  const removed = lists(list('fav', {removedAt: 20}));
  const offline = lists(list('fav', {name: 'Renamed offline', updatedAt: 25, items: {'movie:1': item(30)}}));
  const merged = merge(removed, offline);
  assert.deepEqual(liveLists(merged), []);
  assert.deepEqual(merged.lists.fav, {id: 'fav', name: REMOVED_LIST_NAME, createdAt: 10, updatedAt: 25, removedAt: 20, items: {}});
  assert.equal(encode(merged).includes('Renamed offline'), false);
  assert.equal(encode(merge(offline, removed)), encode(merged));
  assert.equal(encode(merge(merged, offline)), encode(merged));
});

test('a clear suppresses older lists and items while later edits survive', () => {
  const state = lists(list('old', {updatedAt: 5}), list('fav', {updatedAt: 40, items: {'movie:1': item(20), 'movie:2': item(45)}}));
  const merged = merge(state, {lists: {}, clearedAt: 30});
  assert.deepEqual(Object.keys(merged.lists), ['fav']);
  assert.deepEqual(liveItems(merged.lists.fav).map((value) => value.key), ['movie:2']);
});

test('decoding cleans names, rejects bad keys and ids and never pollutes prototypes', () => {
  const payload = '{"v":2,"clearedAt":0,"lists":{"__proto__":{"name":"bad","updatedAt":4,"removedAt":0},'
    + '"good":{"id":"good","name":"  Weekend   picks  ","createdAt":4,"updatedAt":4,"removedAt":0,"items":{"movie:1":{"at":5,"value":true,"snapshot":{"title":"One"}},"bad":{"at":5,"value":true}}},'
    + `"long":{"name":"${'x'.repeat(61)}","updatedAt":4},"bad id":{"name":"x","updatedAt":4}}}`;
  const parsed = decode(payload);
  assert.ok(parsed);
  assert.deepEqual(Object.keys(parsed.lists).sort(), ['good', 'long']);
  assert.equal(parsed.lists.good.name, 'Weekend picks');
  assert.equal(parsed.lists.long.name.length, LIMITS.listName);
  assert.deepEqual(Object.keys(parsed.lists.good.items), ['movie:1']);
  assert.equal(({} as Record<string, unknown>).name, undefined);
  assert.equal(decode('{"v":9}'), null);
});

test('list ids that match inherited property names keep their own records', () => {
  for (const id of ['toString', 'valueOf', 'hasOwnProperty']) {
    const parsed = decode(JSON.stringify({v: 2, clearedAt: 0, lists: {[id]: {name: 'Weekend', createdAt: 10, updatedAt: 10, removedAt: 0, items: {'movie:42': item(11)}}}}));
    assert.ok(parsed);
    assert.equal(contains(parsed, id, 'movie:42'), true);
    assert.equal(encode(merge(empty(), parsed)), encode(parsed));
  }
});

test('merges never evict lists or items above the caps', () => {
  const left: UserList[] = [];
  const right: UserList[] = [];
  for (let index = 0; index < LIMITS.listsMax; index += 1) {
    left.push(list(`a${index}`, {updatedAt: index + 1}));
    right.push(list(`b${index}`, {updatedAt: index + 1}));
  }
  assert.equal(liveLists(merge(lists(...left), lists(...right))).length, LIMITS.listsMax * 2);
});

test('pruning drops removed lists and removed titles older than the tombstone horizon', () => {
  const now = 300 * DAY;
  const state = lists(
    list('gone', {removedAt: now - 100 * DAY}),
    list('recent', {removedAt: now - DAY}),
    list('live', {items: {'movie:1': item(now - 100 * DAY, false), 'movie:2': item(now - 100 * DAY)}}),
  );
  const pruned = prune(state, now);
  assert.deepEqual(Object.keys(pruned.lists).sort(), ['live', 'recent']);
  assert.deepEqual(Object.keys(pruned.lists.live.items), ['movie:2']);
});

test('decoding rejects list items keyed by a v1 id or an IMDb code, live or removed', () => {
  const items = {'v1:8462': item(30), 'imdb:tt0133093': item(30), 'v1:12': item(31, false), 'imdb:tt0111161': item(31, false), 'movie:603': item(20)};
  const parsed = decode(JSON.stringify({v: 2, clearedAt: 0, lists: {fav: {...list('fav'), items}}}));
  assert.ok(parsed);
  assert.deepEqual(Object.keys(parsed.lists.fav.items), ['movie:603']);
});

test('normalize leaves the state as it is, since every item already carries a title key', () => {
  const state = lists(list('fav', {items: {'movie:603': item(30), 'tv:1399': item(20, false)}}));
  assert.equal(normalize(state), state);
});

test('list names are 1 to 60 characters without control characters', () => {
  assert.equal(isValidListName('  Date night  '), true);
  assert.equal(isValidListName('   '), false);
  assert.equal(isValidListName('x'.repeat(61)), false);
  assert.equal(isValidListName('bad\u0007name'), false);
});
