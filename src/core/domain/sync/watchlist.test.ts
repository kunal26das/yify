import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '../keys';
import type {TitleSnapshot, WatchlistState} from '../library';
import {LIMITS} from '../library';
import {readSectionPayload, utf8Bytes} from './canonical';
import {decodeSnapshot} from './snapshot';
import {clamp, decode, empty, encode, liveEntries, merge, normalize, prune, same, WATCHLIST_BUDGET_BYTES, WATCHLIST_SCHEMA} from './watchlist';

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
  assert.equal(decode('{"entries":{},"removed":{},"v":3}'), null);
});

test('a version 1 payload from before the catalog switch reads as empty', () => {
  assert.deepEqual(decode(JSON.stringify({v: 1, entries: {'imdb:tt0133093': {addedAt: 4, snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: ''}}}, removed: {}})), empty());
  assert.deepEqual(decode('{"entries":{},"removed":{}}'), empty());
});

test('decode rejects v1 and IMDb keys in entries and tombstones', () => {
  const snapshot = {title: 'The Matrix', year: 1999, posterPath: null, slug: ''};
  const decoded = decode(JSON.stringify({
    v: 2,
    entries: {'v1:8462': {addedAt: 4, snapshot}, 'imdb:tt0133093': {addedAt: 4, snapshot}, 'movie:603': {addedAt: 4, snapshot}},
    removed: {'v1:12': 9, 'imdb:tt0111161': 9, 'movie:7': 9},
  }));
  assert.deepEqual(decoded, {entries: {'movie:603': {addedAt: 4, snapshot}}, removed: {'movie:7': 9}});
});

test('decode drops invalid keys, stamps and snapshots and keeps only safe image URLs', () => {
  const payload = JSON.stringify({
    v: 2,
    entries: {
      'movie:603': {addedAt: 5, snapshot: {title: 'The Matrix', year: 1999, posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', slug: 'the-matrix'}},
      'movie:0': {addedAt: 5, snapshot: {title: 'Zero'}},
      'movie:12': {addedAt: 'soon', snapshot: {title: 'Bad stamp'}},
      'movie:550': {addedAt: 4, snapshot: {title: 'Proxy art', posterPath: 'https://img.example.invalid/poster.jpg'}},
      'movie:38698': {addedAt: 4, snapshot: {title: 'Resurrections', posterPath: 'https://images.filmhost.net/assets/images/movies/x/medium-cover.jpg'}},
      'tv:1399': {addedAt: 3},
    },
    removed: {'movie:7': 9, 'movie:8': 'x'},
  }).replace('"entries":{', '"entries":{"__proto__":{"addedAt":1,"snapshot":{"title":"Hostile"}},');
  const decoded = decode(payload);
  assert.ok(decoded);
  assert.deepEqual(Object.keys(decoded.entries).sort(), ['movie:38698', 'movie:550', 'movie:603']);
  assert.equal(decoded.entries['movie:550']?.snapshot.posterPath, null);
  assert.equal(decoded.entries['movie:38698']?.snapshot.posterPath, 'https://images.filmhost.net/assets/images/movies/x/medium-cover.jpg');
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

test('normalize leaves the state as it is, since every entry already carries a title key', () => {
  const before = state({'movie:603': 50, 'tv:1399': 40}, {'movie:7': 9});
  assert.equal(normalize(before), before);
});

function liveShaped(count: number, firstId = 30_000): WatchlistState {
  const result: WatchlistState = {entries: {}, removed: {}};
  for (let index = 0; index < count; index += 1) {
    const year = 1990 + (index % 35);
    const slug = `a-fairly-typical-feature-film-title-${index}-${year}`;
    result.entries[`movie:${firstId + index}`] = {
      addedAt: 1_760_000_000_000 + index * 60_000,
      snapshot: {
        title: `A Fairly Typical Feature Film Title ${index}`,
        year,
        posterPath: `https://images.filmhost.net/assets/images/movies/${slug.replaceAll('-', '_')}/medium-cover.jpg`,
        slug,
      },
    };
  }
  return result;
}

test('2,000 live-shaped entries fit the 400,000-byte budget by dropping the oldest posters first', () => {
  const full = liveShaped(LIMITS.watchlist);
  assert.ok(utf8Bytes(JSON.stringify(full)) > WATCHLIST_BUDGET_BYTES);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= WATCHLIST_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  assert.ok(utf8Bytes(payload) > WATCHLIST_BUDGET_BYTES - 1_000);
  const decoded = decode(payload);
  assert.ok(decoded);
  const ordered = liveEntries(decoded);
  assert.equal(ordered.length, LIMITS.watchlist);
  const withPoster = ordered.map((entry) => entry.snapshot.posterPath !== null);
  const firstDropped = withPoster.indexOf(false);
  assert.ok(firstDropped > 0);
  assert.deepEqual(withPoster.slice(firstDropped), withPoster.slice(firstDropped).map(() => false));
  assert.equal(decoded.entries['movie:31999']?.snapshot.posterPath, full.entries['movie:31999']?.snapshot.posterPath);
  assert.equal(decoded.entries['movie:30000']?.snapshot.posterPath, null);
  assert.deepEqual(decoded.entries['movie:30000']?.snapshot.title, full.entries['movie:30000']?.snapshot.title);
  assert.equal(encode(full), payload);
});

test('two devices that sync through budget-trimmed payloads converge on the same state', () => {
  const shared = liveShaped(1_900);
  const phone: WatchlistState = merge(shared, liveShaped(60, 40_000));
  const laptop: WatchlistState = merge(shared, {entries: liveShaped(80, 50_000).entries, removed: {'movie:30005': 1_900_000_000_000}});
  const fromPhone = decode(encode(phone));
  assert.ok(fromPhone);
  const laptopAfter = merge(laptop, fromPhone);
  const fromLaptop = decode(encode(laptopAfter));
  assert.ok(fromLaptop);
  const phoneAfter = merge(phone, fromLaptop);
  assert.equal(encode(phoneAfter), encode(laptopAfter));
  const again = decode(encode(phoneAfter));
  assert.ok(again);
  assert.equal(encode(merge(laptopAfter, again)), encode(laptopAfter));
  assert.ok(utf8Bytes(encode(phoneAfter)) <= WATCHLIST_BUDGET_BYTES);
  assert.equal(phoneAfter.entries['movie:30005'], undefined);
  assert.equal(liveEntries(phoneAfter).length, 1_900 - 1 + 60 + 80);
});

const GENRE_SETS = [['Action', 'Adventure', 'Sci-Fi'], ['Drama'], ['Comedy', 'Romance'], ['Crime', 'Drama', 'Thriller'], ['Animation', 'Family']];

function withFacts(base: WatchlistState): WatchlistState {
  const result: WatchlistState = {entries: {}, removed: {...base.removed}};
  for (const [index, entry] of liveEntries(base).reverse().entries()) {
    const folder = entry.snapshot.slug.replaceAll('-', '_');
    result.entries[entry.key] = {
      addedAt: entry.addedAt,
      snapshot: {
        ...entry.snapshot,
        backdropPath: `https://images.filmhost.net/assets/images/movies/${folder}/background.jpg`,
        rating: 5 + (index % 45) / 10,
        genres: GENRE_SETS[index % GENRE_SETS.length],
      },
    };
  }
  return result;
}

function factFlags(state: WatchlistState, fact: 'backdropPath' | 'rating' | 'genres' | 'posterPath'): boolean[] {
  return liveEntries(state).map((entry) => entry.snapshot[fact] !== undefined && entry.snapshot[fact] !== null);
}

function newestPrefix(flags: readonly boolean[]): boolean {
  const first = flags.indexOf(false);
  return first === -1 || flags.slice(first).every((flag) => !flag);
}

test('2,000 live-shaped entries with backdrops, ratings and genres drop every new fact before any poster', () => {
  const bare = liveShaped(LIMITS.watchlist);
  const full = withFacts(bare);
  assert.ok(utf8Bytes(JSON.stringify(full)) > WATCHLIST_BUDGET_BYTES + 200_000);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= WATCHLIST_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  assert.equal(payload, encode(bare));
  const decoded = decode(payload);
  assert.ok(decoded);
  assert.equal(liveEntries(decoded).length, LIMITS.watchlist);
  for (const fact of ['backdropPath', 'rating', 'genres'] as const) assert.ok(factFlags(decoded, fact).every((flag) => !flag), fact);
  const posters = factFlags(decoded, 'posterPath');
  assert.ok(newestPrefix(posters) && posters[0] && !posters.at(-1));
});

test('1,000 live-shaped entries keep every poster, rating and genre and drop backdrops from the oldest entries first', () => {
  const full = withFacts(liveShaped(1_000));
  assert.ok(utf8Bytes(JSON.stringify(full)) > WATCHLIST_BUDGET_BYTES);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= WATCHLIST_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  assert.ok(utf8Bytes(payload) > WATCHLIST_BUDGET_BYTES - 1_000);
  const decoded = decode(payload);
  assert.ok(decoded);
  for (const fact of ['posterPath', 'rating', 'genres'] as const) assert.ok(factFlags(decoded, fact).every(Boolean), fact);
  const backdrops = factFlags(decoded, 'backdropPath');
  assert.ok(newestPrefix(backdrops) && backdrops[0] && !backdrops.at(-1));
  const newest = liveEntries(full)[0];
  assert.deepEqual(decoded.entries[newest.key], {addedAt: newest.addedAt, snapshot: newest.snapshot});
  assert.equal(encode(decoded), payload);
});

test('a payload trimmed of facts never erases the facts a device holds, and the device sends them back', () => {
  const full = withFacts(liveShaped(40));
  const trimmed = decode(encode(liveShaped(40)));
  assert.ok(trimmed);
  const merged = merge(full, trimmed);
  assert.equal(same(merged, full), true);
  assert.equal(same(merge(trimmed, full), full), true);
  assert.notEqual(encode(merged), encode(trimmed));
});

test('equal stamps join the facts each copy knows, in either order', () => {
  const poster = 'https://images.filmhost.net/assets/images/movies/heat_1995/medium-cover.jpg';
  const left: WatchlistState = {entries: {'movie:1': {addedAt: 5, snapshot: {title: 'Heat', year: 1995, posterPath: null, slug: '', rating: 8.3}}}, removed: {}};
  const right: WatchlistState = {entries: {'movie:1': {addedAt: 5, snapshot: {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', genres: ['Crime']}}}, removed: {}};
  const expected = {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', rating: 8.3, genres: ['Crime']};
  assert.deepEqual(merge(left, right).entries['movie:1']?.snapshot, expected);
  assert.deepEqual(merge(right, left).entries['movie:1']?.snapshot, expected);
  const newer: WatchlistState = {entries: {'movie:1': {addedAt: 6, snapshot: {title: 'Heat', year: 1995, posterPath: null, slug: ''}}}, removed: {}};
  assert.deepEqual(merge(left, newer).entries['movie:1'], newer.entries['movie:1']);
});

function stripFacts(state: WatchlistState): WatchlistState {
  const result: WatchlistState = {entries: {}, removed: {...state.removed}};
  for (const entry of liveEntries(state)) {
    const {title, year, posterPath, slug} = entry.snapshot;
    result.entries[entry.key] = {addedAt: entry.addedAt, snapshot: {title, year, posterPath, slug}};
  }
  return result;
}

function olderClientRead(payload: string): WatchlistState | null {
  const data = readSectionPayload(payload, 2);
  if (data === null) return null;
  const result: WatchlistState = {entries: {}, removed: {}};
  for (const [key, value] of Object.entries((data.entries ?? {}) as Record<string, {addedAt: number; snapshot: unknown}>)) {
    const snapshot = decodeSnapshot(value.snapshot);
    if (snapshot === null) continue;
    result.entries[key as EntryKey] = {addedAt: value.addedAt, snapshot: {title: snapshot.title, year: snapshot.year, posterPath: snapshot.posterPath, slug: snapshot.slug}};
  }
  return result;
}

test('an older client reads the new payload as before: same version, same four fields, and the facts are only extra members', () => {
  const full = withFacts(liveShaped(300));
  const payload = encode(full);
  assert.equal(WATCHLIST_SCHEMA, 2);
  assert.equal(JSON.parse(payload).v, 2);
  const older = olderClientRead(payload);
  assert.ok(older);
  assert.deepEqual(older, stripFacts(decode(payload) ?? empty()));
  assert.equal(liveEntries(older).length, 300);
  assert.equal(olderClientRead(payload.replace('"v":2}', '"v":3}')), null);
});

function syncRounds(devices: WatchlistState[], rounds: number): {server: string; writes: number[]} {
  let server = encode(empty());
  const writes: number[] = [];
  for (let round = 0; round < rounds; round += 1) {
    let written = 0;
    for (let index = 0; index < devices.length; index += 1) {
      const remote = decode(server);
      assert.ok(remote);
      const merged = merge(devices[index], remote);
      devices[index] = merged;
      const payload = encode(merged);
      if (payload !== server) {
        server = payload;
        written += 1;
      }
    }
    writes.push(written);
  }
  return {server, writes};
}

test('two devices with different facts converge on one payload within the budget and then stop writing', () => {
  const shared = liveShaped(1_150);
  const phone = withFacts(merge(shared, liveShaped(40, 40_000)));
  const laptopFacts = withFacts(shared);
  const laptop: WatchlistState = merge(stripFacts(laptopFacts), {entries: liveShaped(50, 50_000).entries, removed: {'movie:30005': 1_900_000_000_000}});
  for (const key of ['movie:30010', 'movie:31100', 'movie:31149'] as const) {
    const entry = laptop.entries[key];
    assert.ok(entry);
    laptop.entries[key] = {...entry, snapshot: {...entry.snapshot, rating: 9.9}};
  }
  const devices = [phone, laptop];
  const {server, writes} = syncRounds(devices, 5);
  assert.deepEqual(writes.slice(-2), [0, 0]);
  assert.equal(encode(devices[0]), server);
  assert.equal(encode(devices[1]), server);
  assert.ok(utf8Bytes(server) <= WATCHLIST_BUDGET_BYTES);
  assert.equal(liveEntries(devices[0]).length, 1_150 - 1 + 40 + 50);
  assert.equal(devices[0].entries['movie:30005'], undefined);
  const synced = decode(server);
  assert.ok(synced);
  assert.equal(synced.entries['movie:31149']?.snapshot.rating, 9.9);
  assert.equal(devices[0].entries['movie:30000']?.snapshot.backdropPath, phone.entries['movie:30000']?.snapshot.backdropPath);
  assert.ok(devices[0].entries['movie:30000']?.snapshot.backdropPath);
  assert.equal(synced.entries['movie:30000']?.snapshot.backdropPath, undefined);
});
