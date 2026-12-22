import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '../keys';
import type {RecentState} from '../library';
import {LIMITS} from '../library';
import {clear, decode, empty, encode, liveEntries, merge, normalize, prune, record, remove} from './recent';

const DAY = 24 * 60 * 60 * 1000;

function snap(title: string) {
  return {title, year: null, posterPath: null, slug: ''};
}

function state(entries: Record<string, number>, removed: Record<string, number> = {}, clearedAt = 0): RecentState {
  const result: RecentState = {entries: {}, removed: {}, clearedAt};
  for (const [key, viewedAt] of Object.entries(entries)) result.entries[key as EntryKey] = {viewedAt, snapshot: snap(key)};
  for (const [key, at] of Object.entries(removed)) result.removed[key as EntryKey] = at;
  return result;
}

function keys(next: RecentState): string[] {
  return liveEntries(next).map((entry) => entry.key);
}

test('an empty state round-trips and junk decodes to an empty state', () => {
  assert.deepEqual(decode(encode(empty())), empty());
  for (const payload of ['', 'not json', '[]', 'null']) assert.deepEqual(decode(payload), empty());
  assert.equal(decode('{"v":3}'), null);
});

test('decoding drops entries with bad keys, stamps or titles and keeps a valid clear horizon', () => {
  const payload = JSON.stringify({
    v: 2,
    entries: {
      'movie:1': {viewedAt: 10, snapshot: snap('One')},
      'show:1': {viewedAt: 10, snapshot: snap('Show')},
      'movie:2': {viewedAt: 10},
      'movie:3': {viewedAt: Number.NaN, snapshot: snap('Three')},
    },
    removed: {'movie:9': 5, 'movie:8': 'nope'},
    clearedAt: 3,
  });
  const parsed = decode(payload);
  assert.ok(parsed);
  assert.deepEqual(keys(parsed), ['movie:1']);
  assert.deepEqual(parsed.removed, {'movie:9': 5});
  assert.equal(parsed.clearedAt, 3);
});

test('decoding rejects entries and tombstones keyed by a v1 id or an IMDb code', () => {
  const parsed = decode(JSON.stringify({
    v: 2,
    entries: {'v1:8462': {viewedAt: 10, snapshot: snap('Old')}, 'imdb:tt0133093': {viewedAt: 10, snapshot: snap('Old')}, 'movie:1': {viewedAt: 10, snapshot: snap('One')}},
    removed: {'v1:12': 5, 'imdb:tt0111161': 5, 'movie:9': 5},
    clearedAt: 0,
  }));
  assert.ok(parsed);
  assert.deepEqual(keys(parsed), ['movie:1']);
  assert.deepEqual(parsed.removed, {'movie:9': 5});
});

test('normalize leaves the state as it is, since every entry already carries a title key', () => {
  const before = state({'movie:1': 10, 'tv:1399': 20});
  assert.equal(normalize(before), before);
});

test('recording promotes a revisited title to the top with a strictly newer stamp', () => {
  let next = state({'movie:1': 10, 'movie:2': 20});
  next = record(next, 'movie:1', snap('movie:1'), 5);
  assert.deepEqual(keys(next), ['movie:1', 'movie:2']);
  assert.equal(next.entries['movie:1']?.viewedAt, 21);
});

test('recording a previously removed title clears its tombstone', () => {
  const removed = remove(state({'movie:1': 10}), 'movie:1', 20);
  assert.deepEqual(removed.removed, {'movie:1': 20});
  const next = record(removed, 'movie:1', snap('movie:1'), 30);
  assert.deepEqual(next.removed, {});
  assert.deepEqual(keys(next), ['movie:1']);
});

test('recording rolls the history at the limit and writes tombstones for the trimmed titles', () => {
  let next = empty();
  for (let index = 0; index < LIMITS.recent + 3; index += 1) next = record(next, `movie:${index + 1}` as EntryKey, snap('x'), index + 1);
  assert.equal(keys(next).length, LIMITS.recent);
  assert.equal(keys(next)[0], `movie:${LIMITS.recent + 3}`);
  assert.deepEqual(Object.keys(next.removed).sort(), ['movie:1', 'movie:2', 'movie:3']);
  const other = state({'movie:1': 2, 'movie:2': 3});
  assert.equal(keys(merge(other, next)).includes('movie:1'), false);
});

test('removing an absent key changes nothing', () => {
  const before = state({'movie:1': 10});
  assert.equal(remove(before, 'movie:404', 50), before);
});

test('clearing drops every entry and tombstone and moves the horizon past every stamp', () => {
  const cleared = clear(state({'movie:1': 9000, 'movie:2': 20}, {'movie:3': 30}), 100);
  assert.deepEqual(cleared, {entries: {}, removed: {}, clearedAt: 9001});
  const after = record(cleared, 'movie:2', snap('movie:2'), 200);
  assert.deepEqual(keys(after), ['movie:2']);
});

test('merging a viewedAt tie picks the same entry whichever side it arrived from', () => {
  const mine: RecentState = {entries: {'movie:1': {viewedAt: 500, snapshot: snap('Zulu')}}, removed: {}, clearedAt: 0};
  const theirs: RecentState = {entries: {'movie:1': {viewedAt: 500, snapshot: snap('Alpha')}}, removed: {}, clearedAt: 0};
  assert.equal(encode(merge(mine, theirs)), encode(merge(theirs, mine)));
});

test('merging is commutative, associative and idempotent', () => {
  const a = state({'movie:1': 10, 'movie:2': 90}, {'movie:5': 40}, 5);
  const b = state({'movie:2': 60, 'movie:3': 30}, {'movie:1': 20}, 8);
  const c = state({'movie:3': 70, 'movie:4': 15}, {'movie:2': 95}, 2);
  assert.equal(encode(merge(a, b)), encode(merge(b, a)));
  assert.equal(encode(merge(merge(a, b), c)), encode(merge(a, merge(b, c))));
  const once = merge(a, b);
  assert.equal(encode(merge(once, once)), encode(once));
});

test('a remote removal buries a local entry viewed before it and a later revisit wins', () => {
  assert.deepEqual(keys(merge(state({'movie:1': 10}), state({}, {'movie:1': 20}))), []);
  assert.deepEqual(keys(merge(state({'movie:1': 30}), state({}, {'movie:1': 20}))), ['movie:1']);
});

test('a remote clear buries older local entries and retires the tombstones it subsumes', () => {
  const merged = merge(state({'movie:1': 10, 'movie:2': 80}, {'movie:3': 10, 'movie:4': 90}), state({}, {}, 50));
  assert.deepEqual(keys(merged), ['movie:2']);
  assert.deepEqual(merged.removed, {'movie:4': 90});
  assert.equal(merged.clearedAt, 50);
});

test('merges never trim the union back to the rolling limit', () => {
  const left: Record<string, number> = {};
  const right: Record<string, number> = {};
  for (let index = 0; index < LIMITS.recent; index += 1) {
    left[`movie:${index + 1}`] = index * 2 + 1;
    right[`tv:${index + 1}`] = index * 2 + 2;
  }
  assert.equal(keys(merge(state(left), state(right))).length, LIMITS.recent * 2);
});

test('pruning retires tombstones past the horizon only', () => {
  const now = 200 * DAY;
  assert.deepEqual(prune(state({}, {'movie:1': now - 91 * DAY, 'movie:2': now - DAY}), now).removed, {'movie:2': now - DAY});
});

test('a hostile document never pollutes Object.prototype', () => {
  decode('{"entries":{},"removed":{"__proto__":{"polluted":true}},"clearedAt":0}');
  merge(decode('{"entries":{},"removed":{"__proto__":7},"clearedAt":0}') ?? empty(), empty());
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});
