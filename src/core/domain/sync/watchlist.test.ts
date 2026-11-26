import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ResolvedTitle} from '../api';
import type {EntryKey, LegacyKey} from '../keys';
import type {TitleSnapshot, WatchlistState} from '../library';
import {LIMITS} from '../library';
import {clamp, decode, empty, encode, liveEntries, merge, normalize, prune} from './watchlist';

const DAY = 24 * 60 * 60 * 1000;

function snap(title: string, posterPath: string | null = null): TitleSnapshot {
  return {title, year: 2020, posterPath, slug: ''};
}

function state(entries: Record<string, number>, removed: Record<string, number> = {}): WatchlistState {
  const result: WatchlistState = {entries: {}, removed: {}};
  for (const [key, addedAt] of Object.entries(entries)) result.entries[key as EntryKey] = {addedAt, snapshot: snap(key)};
  for (const [key, at] of Object.entries(removed)) result.removed[key as EntryKey] = at;
  return result;
}

function keys(next: WatchlistState): string[] {
  return liveEntries(next).map((entry) => entry.key);
}

test('decode survives absent, malformed and non-object payloads', () => {
  for (const payload of ['', 'not json', '42', '[{"id":1}]', 'null']) assert.deepEqual(decode(payload), empty());
});

test('decode refuses a payload from a newer schema so the section turns read-only', () => {
  assert.equal(decode('{"entries":{},"removed":{},"v":2}'), null);
});

test('decode drops invalid keys, stamps and snapshots and never keeps a full image URL', () => {
  const payload = JSON.stringify({
    v: 1,
    entries: {
      'movie:603': {addedAt: 5, snapshot: {title: 'The Matrix', year: 1999, posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', slug: 'the-matrix'}},
      'movie:0': {addedAt: 5, snapshot: {title: 'Zero'}},
      'v1:12': {addedAt: 'soon', snapshot: {title: 'Bad stamp'}},
      'imdb:tt0133093': {addedAt: 4, snapshot: {title: 'Proxy art', posterPath: 'https://img.example.invalid/poster.jpg'}},
      'tv:1399': {addedAt: 3},
    },
    removed: {'movie:7': 9, 'movie:8': 'x'},
  }).replace('"entries":{', '"entries":{"__proto__":{"addedAt":1,"snapshot":{"title":"Hostile"}},');
  const decoded = decode(payload);
  assert.ok(decoded);
  assert.deepEqual(Object.keys(decoded.entries).sort(), ['imdb:tt0133093', 'movie:603']);
  assert.equal(decoded.entries['imdb:tt0133093']?.snapshot.posterPath, null);
  assert.deepEqual(decoded.removed, {'movie:7': 9});
  assert.equal(({} as Record<string, unknown>).addedAt, undefined);
});

test('encode is canonical and round-trips through decode', () => {
  const original = state({'tv:1399': 20, 'movie:603': 10}, {'movie:1': 5});
  const payload = encode(original);
  assert.equal(payload.startsWith('{"entries":{"movie:603":{"addedAt":10,'), true);
  assert.equal(payload.includes(' '), false);
  assert.deepEqual(decode(payload), original);
});

test('a remote addition arrives and a remote removal is honoured', () => {
  const local = state({'movie:1': 100});
  const remote = state({'movie:2': 150}, {'movie:1': 200});
  assert.deepEqual(keys(merge(local, remote)), ['movie:2']);
});

test('a local removal survives a stale remote copy of the same title', () => {
  const local = state({}, {'movie:1': 300});
  const remote = state({'movie:1': 100});
  assert.deepEqual(keys(merge(local, remote)), []);
  assert.deepEqual(merge(local, remote).removed, {'movie:1': 300});
});

test('an add and a removal stamped at the same instant resolve to the removal on both sides', () => {
  const local = state({'movie:4': 700});
  const remote = state({}, {'movie:4': 700});
  assert.deepEqual(keys(merge(local, remote)), []);
  assert.deepEqual(keys(merge(remote, local)), []);
});

test('two devices editing independently converge on the same watchlist', () => {
  const shared = state({'movie:1': 100, 'movie:2': 100});
  const phone = merge(shared, state({'movie:3': 200}));
  const browser = merge(shared, state({}, {'movie:1': 210}));
  const onPhone = merge(phone, browser);
  const onBrowser = merge(browser, onPhone);
  assert.deepEqual(keys(onPhone), ['movie:3', 'movie:2']);
  assert.equal(encode(onPhone), encode(onBrowser));
});

test('merging is idempotent, commutative and associative', () => {
  const a = state({'movie:1': 10, 'movie:2': 90}, {'movie:5': 40});
  const b = state({'movie:2': 60, 'movie:3': 30}, {'movie:1': 20});
  const c = state({'movie:3': 70, 'movie:4': 15}, {'movie:2': 95});
  assert.equal(encode(merge(a, b)), encode(merge(b, a)));
  assert.equal(encode(merge(merge(a, b), c)), encode(merge(a, merge(b, c))));
  const once = merge(a, b);
  assert.equal(encode(merge(once, once)), encode(once));
  assert.equal(encode(merge(once, b)), encode(once));
});

test('the same stamp with different snapshots picks one deterministic winner', () => {
  const left: WatchlistState = {entries: {'movie:1': {addedAt: 5, snapshot: snap('Alpha')}}, removed: {}};
  const right: WatchlistState = {entries: {'movie:1': {addedAt: 5, snapshot: snap('Zulu')}}, removed: {}};
  assert.equal(encode(merge(left, right)), encode(merge(right, left)));
});

test('the newest addition orders first and ties fall back to the key', () => {
  assert.deepEqual(keys(state({'movie:1': 100, 'movie:3': 300, 'movie:2': 300})), ['movie:2', 'movie:3', 'movie:1']);
});

test('merges never evict entries to meet the count cap', () => {
  const left: Record<string, number> = {};
  const right: Record<string, number> = {};
  for (let index = 1; index <= LIMITS.watchlist; index += 1) {
    left[`movie:${index}`] = index;
    right[`movie:${index + LIMITS.watchlist}`] = index;
  }
  assert.equal(keys(merge(state(left), state(right))).length, LIMITS.watchlist * 2);
});

test('prune retires only tombstones past the 90-day horizon', () => {
  const now = 200 * DAY;
  const pruned = prune(state({'movie:1': 1}, {'movie:2': now - 91 * DAY, 'movie:3': now - 10 * DAY}), now);
  assert.deepEqual(pruned.removed, {'movie:3': now - 10 * DAY});
  assert.deepEqual(keys(pruned), ['movie:1']);
});

test('a device whose clock runs a day ahead cannot beat a later edit once its stamps are clamped', () => {
  const serverTime = 1_000_000;
  const aheadRemote = state({'movie:1': serverTime + DAY});
  const laterLocal = state({}, {'movie:1': serverTime + 60_000});
  const unclamped = merge(laterLocal, aheadRemote);
  assert.deepEqual(keys(unclamped), ['movie:1']);
  const clamped = merge(laterLocal, clamp(aheadRemote, serverTime));
  assert.deepEqual(keys(clamped), []);
});

test('normalize rekeys a legacy entry to its resolved title and keeps the earlier addition', () => {
  const legacy: LegacyKey = 'imdb:tt0133093';
  const resolved: ResolvedTitle = {key: 'movie:603', slug: 'the-matrix', title: 'The Matrix', year: 1999, posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', imdbId: 'tt0133093'};
  const before: WatchlistState = {
    entries: {[legacy]: {addedAt: 50, snapshot: {title: 'Matrix', year: 1999, posterPath: null, slug: ''}}, 'movie:603': {addedAt: 80, snapshot: snap('x')}},
    removed: {},
  };
  const after = normalize(before, new Map([[legacy, resolved]]));
  assert.deepEqual(after, {
    entries: {'movie:603': {addedAt: 50, snapshot: {title: 'The Matrix', year: 1999, posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', slug: 'the-matrix'}}},
    removed: {},
  });
  assert.deepEqual(normalize(after, new Map([[legacy, resolved]])), after);
});
