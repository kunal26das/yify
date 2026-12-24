import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EntryKey} from '../keys';
import type {DiaryEntry, DiaryState, TitleSnapshot} from '../library';
import {LIMITS} from '../library';
import {canonicalJson, utf8Bytes} from './canonical';
import {clamp, decode, DIARY_BUDGET_BYTES, empty, encode, encodedBytes, isBareWatchedMark, liveEntries, merge, normalize, same, tombstone} from './diary';

function entry(id: string, updatedAt: number, extra: Partial<DiaryEntry> = {}): DiaryEntry {
  return {
    id,
    key: 'movie:603',
    snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: 'the-matrix'},
    watchedOn: '2026-09-19',
    rating: 7,
    note: 'Private note',
    rewatch: false,
    createdAt: updatedAt,
    updatedAt,
    deletedAt: 0,
    ...extra,
  };
}

function diary(...entries: DiaryEntry[]): DiaryState {
  return {entries: Object.fromEntries(entries.map((value) => [value.id, value])), clearedAt: 0};
}

test('decode keeps valid entries, drops impossible ones and refuses a newer schema', () => {
  const payload = JSON.stringify({
    v: 2,
    clearedAt: 0,
    entries: {
      good: entry('good', 10),
      mismatch: entry('other', 10),
      badKey: entry('badKey', 10, {key: 'show:1' as EntryKey}),
      badStamp: {...entry('badStamp', 10), updatedAt: -1},
      noDate: entry('noDate', 10, {watchedOn: '2026-02-30'}),
      badRating: entry('badRating', 10, {rating: 11 as DiaryEntry['rating']}),
      'bad id!': entry('bad id!', 10),
    },
  });
  const decoded = decode(payload);
  assert.ok(decoded);
  assert.deepEqual(Object.keys(decoded.entries).sort(), ['badRating', 'good', 'noDate']);
  assert.equal(decoded.entries.noDate.watchedOn, null);
  assert.equal(decoded.entries.badRating.rating, null);
  assert.equal(decode(JSON.stringify({v: 3, entries: {}, clearedAt: 0})), null);
  assert.deepEqual(decode(JSON.stringify({v: 1, entries: {a: {}}, clearedAt: 5})), empty());
  assert.deepEqual(decode('{broken'), empty());
});

test('decode rejects entries and tombstones keyed by a v1 id or an IMDb code', () => {
  const payload = JSON.stringify({v: 2, clearedAt: 0, entries: {
    kept: entry('kept', 10),
    v1Entry: entry('v1Entry', 10, {key: 'v1:8462' as EntryKey}),
    imdbEntry: entry('imdbEntry', 10, {key: 'imdb:tt0133093' as EntryKey}),
    v1Gone: entry('v1Gone', 10, {key: 'v1:12' as EntryKey, deletedAt: 12}),
    imdbGone: entry('imdbGone', 10, {key: 'imdb:tt0111161' as EntryKey, deletedAt: 12}),
  }});
  assert.deepEqual(Object.keys(decode(payload)?.entries ?? {}), ['kept']);
});

test('decode trims notes to the limit and stores deleted entries only as minimal tombstones', () => {
  const payload = JSON.stringify({v: 2, clearedAt: 0, entries: {
    long: entry('long', 10, {note: 'x'.repeat(1500)}),
    gone: entry('gone', 10, {deletedAt: 12}),
  }});
  const decoded = decode(payload);
  assert.ok(decoded);
  assert.equal(decoded.entries.long.note.length, 1000);
  assert.deepEqual(decoded.entries.gone, {
    id: 'gone', key: 'movie:603', snapshot: {title: 'Removed entry', year: null, posterPath: null, slug: ''},
    watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 10, updatedAt: 10, deletedAt: 12,
  });
});

test('encoding is canonical, round-trips and is measured in UTF-8 bytes', () => {
  const original = diary(entry('b', 20), entry('a', 10, {note: 'Aé界😀'}));
  const payload = encode(original);
  assert.equal(payload.indexOf('"a":') < payload.indexOf('"b":'), true);
  assert.deepEqual(decode(payload), original);
  assert.equal(encodedBytes(original), utf8Bytes(payload));
});

test('merge keeps concurrent entries and the newest revision independent of merge order', () => {
  const first = diary(entry('one', 10), entry('two', 5));
  const second = diary(entry('one', 20, {note: 'edited'}), entry('three', 30));
  assert.equal(encode(merge(first, second)), encode(merge(second, first)));
  assert.equal(merge(first, second).entries.one.note, 'edited');
  assert.deepEqual(Object.keys(merge(first, second).entries), ['one', 'three', 'two']);
});

test('a deletion wins a revision tie, then the canonical JSON', () => {
  const live = entry('one', 10);
  const removed = tombstone(entry('one', 10), 10);
  assert.equal(merge(diary(live), diary(removed)).entries.one.deletedAt, 10);
  assert.equal(merge(diary(removed), diary(live)).entries.one.deletedAt, 10);
  const a = entry('one', 10, {note: 'a'});
  const b = entry('one', 10, {note: 'b'});
  assert.equal(encode(merge(diary(a), diary(b))), encode(merge(diary(b), diary(a))));
});

test('a clear drops every entry whose latest revision predates it', () => {
  const merged = merge(diary(entry('old', 10), entry('new', 40)), {entries: {}, clearedAt: 30});
  assert.deepEqual(Object.keys(merged.entries), ['new']);
  assert.equal(merged.clearedAt, 30);
});

test('a diary at its full byte budget with quote-heavy notes still encodes within the budget', () => {
  const filler = '"\\'.repeat(450);
  const make = (index: number) => entry(`e${String(index).padStart(4, '0')}`, 1_700_000_000_000 + index, {note: filler});
  const base = encodedBytes(empty());
  const per = encodedBytes(diary(make(0))) - base + 1;
  const entries = Array.from({length: Math.floor((DIARY_BUDGET_BYTES - base) / per)}, (_, index) => make(index));
  while (encodedBytes(diary(...entries)) > DIARY_BUDGET_BYTES) entries.pop();
  const full = diary(...entries);
  assert.ok(encodedBytes(full) <= DIARY_BUDGET_BYTES);
  assert.ok(encodedBytes(full) > DIARY_BUDGET_BYTES - 2000);
  assert.deepEqual(decode(encode(full)), full);
});

test('normalize drops a bare migrated watched mark duplicated by a journal entry for the same title', () => {
  const mark = entry('w1_8462', 30, {key: 'movie:8462', watchedOn: null, rating: null, note: ''});
  const journal = entry('j_abc', 50, {key: 'movie:8462'});
  const deviceA = normalize(diary(mark));
  const deviceB = normalize(diary(journal));
  const onA = normalize(merge(deviceA, deviceB));
  const onB = normalize(merge(deviceB, deviceA));
  assert.equal(encode(onA), encode(onB));
  assert.deepEqual(liveEntries(onA).map((value) => value.id), ['j_abc']);
  assert.equal(onA.entries.w1_8462.deletedAt, 50);
  assert.equal(onA.entries.w1_8462.snapshot.title, 'Removed entry');
});

test('of two bare marks for one title only the smaller id survives, and a mark with details is kept', () => {
  const first = entry('w1_100', 5, {watchedOn: null, rating: null, note: ''});
  const second = entry('w1_200', 9, {watchedOn: null, rating: null, note: ''});
  const kept = normalize(diary(first, second));
  assert.deepEqual(liveEntries(kept).map((value) => value.id), ['w1_100']);
  assert.equal(kept.entries.w1_200.deletedAt, 9);
  const detailed = entry('w1_300', 5, {watchedOn: '2026-01-02', rating: null, note: ''});
  assert.equal(isBareWatchedMark(detailed), false);
  assert.equal(liveEntries(normalize(diary(detailed, entry('j_1', 6)))).length, 2);
});

test('clamping lowers revisions written by a clock that runs ahead', () => {
  const clamped = clamp(diary(entry('one', 5000, {createdAt: 5000})), 4000);
  assert.equal(clamped.entries.one.updatedAt, 4000);
  assert.equal(clamped.entries.one.createdAt, 4000);
});

test('live entries are newest watched date first, undated marks last', () => {
  const state = diary(
    entry('a', 1, {watchedOn: '2026-01-01'}),
    entry('b', 2, {watchedOn: null}),
    entry('c', 3, {watchedOn: '2026-05-01'}),
    tombstone(entry('d', 4), 4),
  );
  assert.deepEqual(liveEntries(state).map((value) => value.id), ['c', 'a', 'b']);
  assert.equal(canonicalJson(liveEntries(state)[0]).includes('"deletedAt":0'), true);
});

const GENRE_SETS = [['Action', 'Adventure', 'Sci-Fi'], ['Drama'], ['Comedy', 'Romance'], ['Crime', 'Drama', 'Thriller'], ['Animation', 'Family']];

function liveShaped(count: number, facts = true): DiaryState {
  const entries: DiaryEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    const year = 1990 + (index % 35);
    const slug = `a-fairly-typical-feature-film-title-${index}-${year}`;
    const folder = slug.replaceAll('-', '_');
    const bare: TitleSnapshot = {title: `A Fairly Typical Feature Film Title ${index}`, year, posterPath: `https://images.filmhost.net/assets/images/movies/${folder}/medium-cover.jpg`, slug};
    const snapshot: TitleSnapshot = facts
      ? {...bare, backdropPath: `https://images.filmhost.net/assets/images/movies/${folder}/background.jpg`, rating: 5 + (index % 45) / 10, genres: GENRE_SETS[index % GENRE_SETS.length]}
      : bare;
    const day = String(1 + (index % 28)).padStart(2, '0');
    entries.push(entry(`j_${String(index).padStart(5, '0')}`, 1_760_000_000_000 + index * 60_000, {
      key: `movie:${30_000 + index}`, snapshot, watchedOn: `2025-11-${day}`, rating: index % 3 === 0 ? null : 7, note: index % 4 === 0 ? 'Watched with friends.' : '',
    }));
  }
  return diary(...entries);
}

function newestFirst(state: DiaryState): TitleSnapshot[] {
  return Object.values(state.entries).sort((a, b) => b.updatedAt - a.updatedAt).map((value) => value.snapshot);
}

function flags(snapshots: readonly TitleSnapshot[], fact: 'backdropPath' | 'rating' | 'genres' | 'posterPath'): boolean[] {
  return snapshots.map((snapshot) => snapshot[fact] !== undefined && snapshot[fact] !== null);
}

function newestPrefix(values: readonly boolean[]): boolean {
  const first = values.indexOf(false);
  return first === -1 || values.slice(first).every((value) => !value);
}

test('2,000 live-shaped diary entries stay within 800,000 bytes and drop every new fact before any poster', () => {
  const count = 2_000;
  assert.ok(count <= LIMITS.diary);
  const full = liveShaped(count);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= DIARY_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  assert.equal(payload, encode(liveShaped(count, false)));
  const decoded = decode(payload);
  assert.ok(decoded);
  const snapshots = newestFirst(decoded);
  assert.equal(snapshots.length, count);
  for (const fact of ['backdropPath', 'rating', 'genres'] as const) assert.ok(flags(snapshots, fact).every((value) => !value), fact);
  const posters = flags(snapshots, 'posterPath');
  assert.ok(newestPrefix(posters) && posters[0] && !posters.at(-1));
});

test('1,500 live-shaped diary entries keep every poster, rating and genre and drop backdrops from the oldest revisions first', () => {
  const full = liveShaped(1_500);
  assert.ok(utf8Bytes(JSON.stringify(full)) > DIARY_BUDGET_BYTES);
  const payload = encode(full);
  assert.ok(utf8Bytes(payload) <= DIARY_BUDGET_BYTES, `${utf8Bytes(payload)} bytes`);
  const decoded = decode(payload);
  assert.ok(decoded);
  const snapshots = newestFirst(decoded);
  for (const fact of ['posterPath', 'rating', 'genres'] as const) assert.ok(flags(snapshots, fact).every(Boolean), fact);
  const backdrops = flags(snapshots, 'backdropPath');
  assert.ok(newestPrefix(backdrops) && backdrops[0] && !backdrops.at(-1));
  assert.equal(encode(decoded), payload);
});

test('a revision tie joins the snapshot facts of both copies while the other fields still pick one winner', () => {
  const poster = 'https://images.filmhost.net/assets/images/movies/heat_1995/medium-cover.jpg';
  const a = entry('one', 10, {note: 'a', snapshot: {title: 'Heat', year: 1995, posterPath: null, slug: '', rating: 8.3}});
  const b = entry('one', 10, {note: 'b', snapshot: {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', genres: ['Crime']}});
  const expected = {title: 'Heat', year: 1995, posterPath: poster, slug: 'heat', rating: 8.3, genres: ['Crime']};
  for (const merged of [merge(diary(a), diary(b)), merge(diary(b), diary(a))]) {
    assert.equal(merged.entries.one.note, 'b');
    assert.deepEqual(merged.entries.one.snapshot, expected);
  }
  const removed = tombstone(a, 10);
  assert.equal(merge(diary(b), diary(removed)).entries.one.deletedAt, 10);
});

test('two devices with different diary facts converge on one payload and then stop writing', () => {
  const phone = liveShaped(1_800);
  const laptop = liveShaped(1_800, false);
  laptop.entries.j_01799 = {...laptop.entries.j_01799, snapshot: {...laptop.entries.j_01799.snapshot, rating: 9.9}};
  laptop.entries.j_00004 = tombstone(laptop.entries.j_00004, 1_900_000_000_000);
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
  assert.ok(utf8Bytes(server) <= DIARY_BUDGET_BYTES);
  assert.ok(devices[0].entries.j_00004.deletedAt > 0);
  assert.equal(decode(server)?.entries.j_01799.snapshot.rating, 9.9);
  assert.ok(devices[0].entries.j_00001.snapshot.backdropPath);
  assert.equal(same(merge(devices[0], decode(server) ?? empty()), devices[0]), true);
});
