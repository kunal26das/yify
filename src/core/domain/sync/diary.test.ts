import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ResolvedTitle} from '../api';
import type {EntryKey} from '../keys';
import type {DiaryEntry, DiaryState} from '../library';
import {canonicalJson, utf8Bytes} from './canonical';
import {clamp, decode, DIARY_BUDGET_BYTES, empty, encode, encodedBytes, isBareWatchedMark, liveEntries, merge, normalize, tombstone} from './diary';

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

test('a deletion wins a revision tie, then a resolved key beats a legacy key, then the canonical JSON', () => {
  const live = entry('one', 10);
  const removed = tombstone(entry('one', 10), 10);
  assert.equal(merge(diary(live), diary(removed)).entries.one.deletedAt, 10);
  assert.equal(merge(diary(removed), diary(live)).entries.one.deletedAt, 10);
  const legacy = entry('one', 10, {key: 'v1:8462'});
  assert.equal(merge(diary(legacy), diary(live)).entries.one.key, 'movie:603');
  assert.equal(merge(diary(live), diary(legacy)).entries.one.key, 'movie:603');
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
  const resolved: ResolvedTitle = {key: 'movie:603', slug: 'the-matrix', title: 'The Matrix', year: 1999, posterPath: null, imdbId: 'tt0133093'};
  const mark = entry('w1_8462', 30, {key: 'v1:8462', watchedOn: null, rating: null, note: ''});
  const journal = entry('j_abc', 50, {key: 'imdb:tt0133093'});
  const resolutions = new Map([['v1:8462', resolved], ['imdb:tt0133093', resolved]] as const);
  const deviceA = normalize(diary(mark), resolutions);
  const deviceB = normalize(diary(journal), resolutions);
  const onA = normalize(merge(deviceA, deviceB), resolutions);
  const onB = normalize(merge(deviceB, deviceA), resolutions);
  assert.equal(encode(onA), encode(onB));
  assert.deepEqual(liveEntries(onA).map((value) => value.id), ['j_abc']);
  assert.equal(onA.entries.w1_8462.deletedAt, 50);
  assert.equal(onA.entries.w1_8462.snapshot.title, 'Removed entry');
});

test('of two bare marks for one title only the smaller id survives, and a mark with details is kept', () => {
  const first = entry('w1_100', 5, {watchedOn: null, rating: null, note: ''});
  const second = entry('w1_200', 9, {watchedOn: null, rating: null, note: ''});
  const kept = normalize(diary(first, second), new Map());
  assert.deepEqual(liveEntries(kept).map((value) => value.id), ['w1_100']);
  assert.equal(kept.entries.w1_200.deletedAt, 9);
  const detailed = entry('w1_300', 5, {watchedOn: '2026-01-02', rating: null, note: ''});
  assert.equal(isBareWatchedMark(detailed), false);
  assert.equal(liveEntries(normalize(diary(detailed, entry('j_1', 6)), new Map())).length, 2);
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
