import assert from 'node:assert/strict';
import {test} from 'node:test';
import {liveEntries as liveDiary} from '../sync/diary';
import {liveItems, liveLists} from '../sync/lists';
import {liveEntries as liveRecent} from '../sync/recent';
import {liveEntries as liveWatchlist} from '../sync/watchlist';
import {
  buildLegacyIndex,
  convertCollections,
  convertConsent,
  convertHistory,
  convertJournal,
  convertPreferences,
  convertWatchedMarks,
  convertWatchlist,
  historyLegacyKey,
  journalMovieIds,
  legacyKeyFor,
  mergeTerms,
} from './convert';
import {
  parseHistory,
  parseJournal,
  parseLibrary,
  parseLocalSettings,
  parsePrivacyChoices,
  parseSyncedPreferences,
  parseWatchlistItems,
  parseWatchlistState,
} from './v1Formats';

const WATCHLIST = JSON.stringify([
  {id: 8462, imdbCode: 'tt0133093', title: 'The Matrix', year: 1999, posterUrls: ['https://img.example.invalid/m.jpg'], summary: 'x'},
  {id: 77, imdbCode: '', title: 'No code', year: 2001},
  {id: -1, title: 'Bad id'},
]);
const MARKS = JSON.stringify({version: 2, items: [], marks: {8462: {at: 1_700_000_000_500, deleted: false}, 99: {at: 1_700_000_000_700, deleted: true}, bad: {at: 1}}});
const JOURNAL = JSON.stringify({version: 1, clearedAt: 0, entries: {
  j_a: {id: 'j_a', movie: {id: 8462, title: 'Matrix (journal)', year: 1999, runtimeMinutes: 136, genres: ['Action'], posterUrl: 'https://img.example.invalid/j.jpg'}, watchedOn: '2026-01-02', rating: 9, note: 'First', updatedAt: 100, deletedAt: 0},
  j_b: {id: 'j_b', movie: {id: 8462, title: 'Matrix (journal)', year: 1999, runtimeMinutes: 136, genres: [], posterUrl: null}, watchedOn: '2026-03-04', rating: null, note: '', updatedAt: 200, deletedAt: 0},
  j_c: {id: 'j_c', movie: {id: 555, title: 'Only in journal', year: 2010, runtimeMinutes: 0, genres: [], posterUrl: null}, watchedOn: '2026-02-01', rating: 4, note: 'gone', updatedAt: 150, deletedAt: 160},
}});
const LIBRARY = JSON.stringify({version: 1, clearedAt: 5, watched: {8462: {at: 50, value: true}, 321: {at: 60, value: true}, 4: {at: 2, value: true}, 9: {at: 70, value: false}},
  collections: {c_fav: {name: '  Date   night ', updatedAt: 40, removedAt: 0}, c_old: {name: 'Private', updatedAt: 30, removedAt: 35}},
  memberships: {c_fav: {8462: {at: 41, value: true}, 321: {at: 42, value: false}}, c_old: {8462: {at: 31, value: true}}}});
const HISTORY = JSON.stringify({version: 1, clearedAt: 0, removed: {'movie:12': 15},
  entries: [{key: 'movie:8462', title: 'Matrix (history)', watchedAt: 30, imageUrl: 'https://img.example.invalid/h.jpg'}, {key: 'show:944947', title: 'Game of Thrones', watchedAt: 20}, {key: 'movie:12', title: 'Old', watchedAt: 10}]});

function index() {
  return buildLegacyIndex({
    watchlist: parseWatchlistItems(WATCHLIST) ?? [],
    journals: [parseJournal(JOURNAL)].filter((value) => value !== null),
    histories: [parseHistory(HISTORY)].filter((value) => value !== null),
  });
}

test('a watchlist item with an IMDb code and a journal entry for the same v1 id share one imdb key', () => {
  const legacy = index();
  assert.equal(legacyKeyFor(8462, legacy), 'imdb:tt0133093');
  assert.equal(legacyKeyFor(555, legacy), 'v1:555');
  const watchlist = convertWatchlist(parseWatchlistState(JSON.stringify({items: JSON.parse(WATCHLIST), marks: JSON.parse(MARKS).marks})) ?? {items: [], marks: {}}, legacy);
  const diary = convertJournal(parseJournal(JOURNAL) ?? {entries: {}, clearedAt: 0}, legacy);
  assert.deepEqual(liveWatchlist(watchlist).map((entry) => entry.key), ['imdb:tt0133093', 'v1:77']);
  assert.deepEqual([...new Set(liveDiary(diary).map((entry) => entry.key))], ['imdb:tt0133093']);
});

test('watchlist order is kept from v1 marks, newest first, and deleted marks become tombstones', () => {
  const legacy = index();
  const state = convertWatchlist({items: parseWatchlistItems(WATCHLIST) ?? [], marks: JSON.parse(MARKS).marks}, legacy);
  assert.equal(state.entries['imdb:tt0133093']?.addedAt, 1_700_000_000_500);
  assert.equal(state.entries['v1:77']?.addedAt, 1001);
  assert.equal(state.removed['v1:99'], 1_700_000_000_700);
  assert.deepEqual(state.entries['imdb:tt0133093']?.snapshot, {title: 'The Matrix', year: 1999, posterPath: null, slug: ''});
});

test('no v1 image URL survives any conversion', () => {
  const legacy = index();
  const outputs = [
    convertWatchlist({items: parseWatchlistItems(WATCHLIST) ?? [], marks: {}}, legacy),
    convertJournal(parseJournal(JOURNAL) ?? {entries: {}, clearedAt: 0}, legacy),
    convertHistory(parseHistory(HISTORY) ?? {entries: [], removed: {}, clearedAt: 0}, legacy),
    convertCollections(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, legacy),
  ];
  for (const output of outputs) assert.equal(/https?:|img\.|example\.invalid/.test(JSON.stringify(output)), false);
});

test('journal entries after the earliest live one for the same title are rewatches and deleted ones are tombstones', () => {
  const diary = convertJournal(parseJournal(JOURNAL) ?? {entries: {}, clearedAt: 0}, index());
  assert.equal(diary.entries.j_a.rewatch, false);
  assert.equal(diary.entries.j_b.rewatch, true);
  assert.equal(diary.entries.j_a.createdAt, 100);
  assert.equal(diary.entries.j_c.deletedAt, 160);
  assert.equal(diary.entries.j_c.note, '');
  assert.equal(diary.entries.j_c.snapshot.title, 'Removed entry');
});

test('a watched mark plus a journal entry for the same movie produce only the journal entries', () => {
  const legacy = index();
  const journal = parseJournal(JOURNAL);
  assert.ok(journal);
  const marks = convertWatchedMarks(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, journalMovieIds([journal]), legacy);
  assert.deepEqual(Object.keys(marks.entries), ['w1_321']);
  assert.deepEqual(marks.entries.w1_321, {
    id: 'w1_321', key: 'v1:321', snapshot: {title: 'Title unavailable', year: null, posterPath: null, slug: ''},
    watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 60, updatedAt: 60, deletedAt: 0,
  });
});

test('collections become lists with the same ids, removed ones minimal, and memberships keep their marks', () => {
  const lists = convertCollections(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, index());
  assert.deepEqual(liveLists(lists).map((list) => [list.id, list.name]), [['c_fav', 'Date night']]);
  assert.deepEqual(liveItems(lists.lists.c_fav).map((item) => item.key), ['imdb:tt0133093']);
  assert.equal(lists.lists.c_fav.items['v1:321']?.value, false);
  assert.deepEqual(lists.lists.c_old, {id: 'c_old', name: 'Removed list', createdAt: 30, updatedAt: 30, removedAt: 35, items: {}});
  assert.equal(lists.clearedAt, 5);
});

test('history becomes recent entries with show digits zero-padded into imdb keys', () => {
  const legacy = index();
  assert.equal(historyLegacyKey('show:944947', legacy), 'imdb:tt0944947');
  assert.equal(historyLegacyKey('show:tt0903747', legacy), 'imdb:tt0903747');
  assert.equal(historyLegacyKey('movie:8462', legacy), 'imdb:tt0133093');
  assert.equal(historyLegacyKey('anime:1', legacy), null);
  const recent = convertHistory(parseHistory(HISTORY) ?? {entries: [], removed: {}, clearedAt: 0}, legacy);
  assert.deepEqual(liveRecent(recent).map((entry) => entry.key), ['imdb:tt0133093', 'imdb:tt0944947']);
  assert.equal(recent.entries['imdb:tt0133093']?.snapshot.title, 'The Matrix');
  assert.deepEqual(recent.removed, {'v1:12': 15});
});

test('local settings become stamped preferences with the tmdb prefix stripped', () => {
  const settings = parseLocalSettings({
    theme: 'light',
    watchRegion: 'IN',
    streamingServices: JSON.stringify({IN: ['tmdb:8', 'tmdb:8', 'netflix', 'tmdb:119'], in: ['tmdb:1']}),
    historyPaused: 'true',
    playback: JSON.stringify({autoplayTrailers: true, trailerCaptions: true}),
  });
  const state = convertPreferences(settings, 777);
  assert.deepEqual(state.values, {theme: 'light', accent: 'default', region: 'IN', services: {IN: [8, 119]}, recentPaused: true, trailerCaptions: true});
  assert.deepEqual(state.stamps, {theme: 777, accent: 0, region: 777, services: 777, recentPaused: 777, trailerCaptions: 777});
  assert.deepEqual(convertPreferences(parseLocalSettings({watchRegion: ''}), 1).values.region, null);
  assert.deepEqual(convertPreferences(parseLocalSettings({}), 1).stamps, {theme: 0, accent: 0, region: 0, services: 0, recentPaused: 0, trailerCaptions: 0});
});

test('synced v1 preferences keep only the fields v2 still has', () => {
  const parsed = parseSyncedPreferences(JSON.stringify({theme: 'system', watchRegion: 'US', streamingServices: {US: ['tmdb:15']}, historyPaused: false,
    browseDefaults: {sort_by: 'seeds'}, playback: {trailerCaptions: false, miniPlayer: true}, notify: {dailyPicks: true}}));
  assert.deepEqual(parsed, {theme: 'system', watchRegion: 'US', streamingServices: {US: [15]}, historyPaused: false, trailerCaptions: false});
});

test('privacy choices pass the v1 validity check before they carry over', () => {
  const valid = {adultConfirmed: true, analytics: true, youtube: false, updatedAt: '2026-10-01T10:00:00.000Z', noticeVersion: '2026-09-25-v2'};
  const parsed = parsePrivacyChoices(JSON.stringify(valid));
  assert.ok(parsed);
  assert.deepEqual(convertConsent(parsed), {analytics: true, youtube: false, noticeVersion: '2026-09-25-v2', decidedAt: '2026-10-01T10:00:00.000Z'});
  assert.equal(parsePrivacyChoices(JSON.stringify({...valid, noticeVersion: 'old'})), null);
  assert.equal(parsePrivacyChoices(JSON.stringify({...valid, adultConfirmed: false})), null);
  assert.equal(parsePrivacyChoices('{"analytics":true}'), null);
});

test('recent searches merge case-insensitively up to the limit', () => {
  assert.deepEqual(mergeTerms(['Dune'], ['dune', 'Alien', ' ', 'alien', 'Heat'], 2), ['Dune', 'Alien']);
});

test('corrupt sources parse as null so one bad key never stops the others', () => {
  assert.equal(parseWatchlistItems('{broken'), null);
  assert.equal(parseLibrary('[]'), null);
  assert.equal(parseHistory('nope'), null);
  assert.equal(parseJournal('{"version":2}'), null);
});
