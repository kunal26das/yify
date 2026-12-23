import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '../keys';
import type {ListItem, ListsState, TitleSnapshot, UserList} from '../library';
import {LIMITS} from '../library';
import {utf8Bytes} from './canonical';
import {decode, empty, encode, isValidListName, liveItems, liveLists, LISTS_BUDGET_BYTES, merge, normalize, prune, REMOVED_LIST_NAME, same} from './lists';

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

const GENRE_SETS = [['Action', 'Adventure', 'Sci-Fi'], ['Drama'], ['Comedy', 'Romance'], ['Crime', 'Drama', 'Thriller'], ['Animation', 'Family']];
const START = 1_760_000_000_000;

function liveSnapshot(index: number, title: string, facts: boolean): TitleSnapshot {
  const year = 1990 + (index % 35);
  const slug = `${title.toLowerCase().replaceAll(' ', '-')}-${year}`;
  const folder = slug.replaceAll('-', '_');
  const bare = {title, year, posterPath: `https://images.filmhost.net/assets/images/movies/${folder}/medium-cover.jpg`, slug};
  if (!facts) return bare;
  return {
    ...bare,
    backdropPath: `https://images.filmhost.net/assets/images/movies/${folder}/background.jpg`,
    rating: 5 + (index % 45) / 10,
    genres: GENRE_SETS[index % GENRE_SETS.length],
  };
}

function liveShapedLists(count: number, options: {facts?: boolean; title?: (index: number) => string; perList?: number} = {}): ListsState {
  const perList = options.perList ?? Math.ceil(count / LIMITS.listsMax);
  const result: ListsState = {lists: {}, clearedAt: 0};
  for (let index = 0; index < count; index += 1) {
    const id = `list_${String(Math.floor(index / perList)).padStart(3, '0')}`;
    const target = result.lists[id] ?? {id, name: `Shelf ${id}`, createdAt: START, updatedAt: START, removedAt: 0, items: {}};
    const title = options.title?.(index) ?? `A Fairly Typical Feature Film Title ${index}`;
    target.items[`movie:${30_000 + index}`] = {at: START + index * 60_000, value: true, snapshot: liveSnapshot(index, title, options.facts !== false)};
    result.lists[id] = target;
  }
  return result;
}

function itemOf(state: ListsState, key: EntryKey): ListItem | undefined {
  return Object.values(state.lists).map((value) => value.items[key]).find((value) => value !== undefined);
}

function newestFirst(state: ListsState): TitleSnapshot[] {
  return liveLists(state).flatMap((value) => liveItems(value)).sort((a, b) => b.at - a.at).map((value) => value.snapshot);
}

function flags(snapshots: readonly TitleSnapshot[], fact: 'backdropPath' | 'rating' | 'genres' | 'posterPath'): boolean[] {
  return snapshots.map((snapshot) => snapshot[fact] !== undefined && snapshot[fact] !== null);
}

function newestPrefix(values: readonly boolean[]): boolean {
  const first = values.indexOf(false);
  return first === -1 || values.slice(first).every((value) => !value);
}

test('2,000 live-shaped list items stay within 300,000 bytes and drop every new fact before any poster', () => {
  const full = liveShapedLists(LIMITS.listItemsTotal, {title: (index) => `Feature ${index}`});
  assert.equal(liveLists(full).length, LIMITS.listsMax);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= LISTS_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  assert.equal(payload, encode(liveShapedLists(LIMITS.listItemsTotal, {title: (index) => `Feature ${index}`, facts: false})));
  const decoded = decode(payload);
  assert.ok(decoded);
  const snapshots = newestFirst(decoded);
  assert.equal(snapshots.length, LIMITS.listItemsTotal);
  for (const fact of ['backdropPath', 'rating', 'genres'] as const) assert.ok(flags(snapshots, fact).every((value) => !value), fact);
  const posters = flags(snapshots, 'posterPath');
  assert.ok(newestPrefix(posters) && posters[0] && !posters.at(-1));
});

test('800 live-shaped list items keep every poster, rating and genre and drop backdrops from the oldest items first', () => {
  const full = liveShapedLists(800);
  assert.ok(utf8Bytes(JSON.stringify(full)) > LISTS_BUDGET_BYTES);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= LISTS_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  const decoded = decode(payload);
  assert.ok(decoded);
  const snapshots = newestFirst(decoded);
  for (const fact of ['posterPath', 'rating', 'genres'] as const) assert.ok(flags(snapshots, fact).every(Boolean), fact);
  const backdrops = flags(snapshots, 'backdropPath');
  assert.ok(newestPrefix(backdrops) && backdrops[0] && !backdrops.at(-1));
  assert.equal(encode(decoded), payload);
});

test('an item added twice at the same instant keeps the facts of both copies, and a removal still wins the tie', () => {
  const poster = 'https://images.filmhost.net/assets/images/movies/heat_1995/medium-cover.jpg';
  const a = lists(list('fav', {items: {'movie:1': {at: 20, value: true, snapshot: {title: 'Heat', year: 1995, posterPath: null, slug: '', rating: 8.3}}}}));
  const b = lists(list('fav', {items: {'movie:1': {at: 20, value: true, snapshot: {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', genres: ['Crime']}}}}));
  const expected = {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', rating: 8.3, genres: ['Crime']};
  assert.deepEqual(merge(a, b).lists.fav.items['movie:1']?.snapshot, expected);
  assert.deepEqual(merge(b, a).lists.fav.items['movie:1']?.snapshot, expected);
  const removal = lists(list('fav', {items: {'movie:1': item(20, false)}}));
  assert.equal(contains(merge(a, removal), 'fav', 'movie:1'), false);
  assert.equal(contains(merge(removal, b), 'fav', 'movie:1'), false);
});

test('two devices with different list facts converge on one payload and then stop writing', () => {
  const phone = liveShapedLists(900);
  const laptop = liveShapedLists(900, {facts: false});
  for (const id of Object.keys(laptop.lists)) {
    const target = laptop.lists[id];
    for (const key of Object.keys(target.items) as EntryKey[]) {
      const value = target.items[key];
      if (value !== undefined && key.endsWith('7')) target.items[key] = {...value, snapshot: {...value.snapshot, rating: 9.9}};
    }
  }
  laptop.lists.list_000.items['movie:30000'] = item(START + 1_000 * 60_000, false);
  const devices = [phone, laptop];
  let server = encode(empty());
  const writes: number[] = [];
  for (let round = 0; round < 5; round += 1) {
    let written = 0;
    for (let index = 0; index < devices.length; index += 1) {
      const remote = decode(server);
      assert.ok(remote);
      devices[index] = merge(devices[index], remote);
      const payload = encode(devices[index]);
      if (payload !== server) {
        server = payload;
        written += 1;
      }
    }
    writes.push(written);
  }
  assert.deepEqual(writes.slice(-2), [0, 0]);
  assert.equal(encode(devices[0]), server);
  assert.equal(encode(devices[1]), server);
  assert.ok(utf8Bytes(server) <= LISTS_BUDGET_BYTES);
  assert.equal(contains(devices[0], 'list_000', 'movie:30000'), false);
  assert.equal(itemOf(devices[1], 'movie:30887')?.snapshot.rating, 9.9);
  assert.equal(itemOf(decode(server) ?? empty(), 'movie:30887')?.snapshot.rating, 9.9);
  assert.ok(itemOf(devices[0], 'movie:30001')?.snapshot.backdropPath);
  assert.equal(itemOf(decode(server) ?? empty(), 'movie:30001')?.snapshot.backdropPath, undefined);
  assert.equal(same(merge(devices[0], decode(server) ?? empty()), devices[0]), true);
});
