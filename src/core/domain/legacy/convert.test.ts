import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEFAULT_ALERT_PREFERENCES} from '../alerts';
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
  historyKey,
  journalMovieIds,
  mergeTerms,
  movieKeyFor,
  showKeyFor,
} from './convert';
import {
  parseHistory,
  parseJournal,
  parseLibrary,
  parseLocalSettings,
  parsePrivacyChoices,
  parseSyncedPreferences,
  parseV1NotificationsEnabled,
  parseWatchlistItems,
  parseWatchlistState,
} from './v1Formats';

const COVER = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/medium-cover.jpg';
const JOURNAL_COVER = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/large-cover.jpg';
const HISTORY_COVER = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/small-cover.jpg';
const WATCHLIST = JSON.stringify([
  {id: 8462, imdbCode: 'tt0133093', title: 'The Matrix', year: 1999, posterUrls: ['https://img.example.invalid/m.jpg', COVER], summary: 'x'},
  {id: 77, imdbCode: '', title: 'No code', year: 2001},
  {id: -1, title: 'Bad id'},
]);
const MARKS = JSON.stringify({version: 2, items: [], marks: {8462: {at: 1_700_000_000_500, deleted: false}, 99: {at: 1_700_000_000_700, deleted: true}, bad: {at: 1}}});
const JOURNAL = JSON.stringify({version: 1, clearedAt: 0, entries: {
  j_a: {id: 'j_a', movie: {id: 8462, title: 'Matrix (journal)', year: 1999, runtimeMinutes: 136, genres: ['Action'], posterUrl: JOURNAL_COVER}, watchedOn: '2026-01-02', rating: 9, note: 'First', updatedAt: 100, deletedAt: 0},
  j_b: {id: 'j_b', movie: {id: 8462, title: 'Matrix (journal)', year: 1999, runtimeMinutes: 136, genres: [], posterUrl: null}, watchedOn: '2026-03-04', rating: null, note: '', updatedAt: 200, deletedAt: 0},
  j_c: {id: 'j_c', movie: {id: 555, title: 'Only in journal', year: 2010, runtimeMinutes: 0, genres: [], posterUrl: null}, watchedOn: '2026-02-01', rating: 4, note: 'gone', updatedAt: 150, deletedAt: 160},
}});
const LIBRARY = JSON.stringify({version: 1, clearedAt: 5, watched: {8462: {at: 50, value: true}, 321: {at: 60, value: true}, 4: {at: 2, value: true}, 9: {at: 70, value: false}},
  collections: {c_fav: {name: '  Date   night ', updatedAt: 40, removedAt: 0}, c_old: {name: 'Private', updatedAt: 30, removedAt: 35}},
  memberships: {c_fav: {8462: {at: 41, value: true}, 321: {at: 42, value: false}}, c_old: {8462: {at: 31, value: true}}}});
const HISTORY = JSON.stringify({version: 1, clearedAt: 0, removed: {'movie:12': 15},
  entries: [{key: 'movie:8462', title: 'Matrix (history)', watchedAt: 30, imageUrl: HISTORY_COVER}, {key: 'show:944947', title: 'Game of Thrones', watchedAt: 20, imageUrl: 'https://img.example.invalid/h.jpg'}, {key: 'movie:12', title: 'Old', watchedAt: 10}]});

function index() {
  return buildLegacyIndex({
    watchlist: parseWatchlistItems(WATCHLIST) ?? [],
    journals: [parseJournal(JOURNAL)].filter((value) => value !== null),
    histories: [parseHistory(HISTORY)].filter((value) => value !== null),
  });
}

test('v1 movie ids become movie keys directly, so a watchlist item and a journal entry share one key', () => {
  const legacy = index();
  assert.equal(movieKeyFor(8462), 'movie:8462');
  const watchlist = convertWatchlist(parseWatchlistState(JSON.stringify({items: JSON.parse(WATCHLIST), marks: JSON.parse(MARKS).marks})) ?? {items: [], marks: {}}, legacy);
  const diary = convertJournal(parseJournal(JOURNAL) ?? {entries: {}, clearedAt: 0}, legacy);
  assert.deepEqual(liveWatchlist(watchlist).map((entry) => entry.key), ['movie:8462', 'movie:77']);
  assert.deepEqual([...new Set(liveDiary(diary).map((entry) => entry.key))], ['movie:8462']);
});

test('watchlist order is kept from v1 marks, newest first, and deleted marks become tombstones', () => {
  const legacy = index();
  const state = convertWatchlist({items: parseWatchlistItems(WATCHLIST) ?? [], marks: JSON.parse(MARKS).marks}, legacy);
  assert.equal(state.entries['movie:8462']?.addedAt, 1_700_000_000_500);
  assert.equal(state.entries['movie:77']?.addedAt, 1001);
  assert.equal(state.removed['movie:99'], 1_700_000_000_700);
  assert.deepEqual(state.entries['movie:8462']?.snapshot, {title: 'The Matrix', year: 1999, posterPath: COVER, slug: '', genres: ['Action']});
});

test('v1 movie facts carry over: backdrop, rating and genres from the stored movie, genres from the journal and rating from history', () => {
  const backdrop = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/background.jpg';
  const items = parseWatchlistItems(JSON.stringify([
    {id: 8462, imdbCode: 'tt0133093', title: 'The Matrix', year: 1999, rating: 8.7, genres: ['Action', 'Sci-Fi'], posterUrls: [COVER], backgroundImageUrl: backdrop},
    {id: 321, imdbCode: '', title: 'Unsafe facts', year: 2004, rating: 42, genres: ['<b>bold</b>', 7], posterUrls: [], backgroundImageUrl: 'https://img.example.invalid/background.jpg'},
    {id: 555, imdbCode: '', title: 'Only in journal', year: 2010},
  ])) ?? [];
  assert.deepEqual(items.map((item) => [item.backdropUrl, item.rating, item.genres]), [
    [backdrop, 8.7, ['Action', 'Sci-Fi']],
    [null, null, ['<b>bold</b>']],
    [null, null, []],
  ]);
  const journal = parseJournal(JOURNAL);
  const history = parseHistory(JSON.stringify({version: 1, clearedAt: 0, removed: {},
    entries: [{key: 'movie:555', title: 'Only in journal', watchedAt: 40, rating: 6.4}, {key: 'movie:8462', title: 'The Matrix', watchedAt: 30, rating: 9.9}]}));
  assert.ok(journal && history);
  const legacy = buildLegacyIndex({watchlist: items, journals: [journal], histories: [history]});
  const watchlist = convertWatchlist({items, marks: {}}, legacy);
  assert.deepEqual(watchlist.entries['movie:8462']?.snapshot, {title: 'The Matrix', year: 1999, posterPath: COVER, slug: '', backdropPath: backdrop, rating: 8.7, genres: ['Action', 'Sci-Fi']});
  assert.deepEqual(watchlist.entries['movie:321']?.snapshot, {title: 'Unsafe facts', year: 2004, posterPath: null, slug: ''});
  assert.deepEqual(watchlist.entries['movie:555']?.snapshot, {title: 'Only in journal', year: 2010, posterPath: null, slug: '', rating: 6.4});
  const diary = convertJournal(journal, legacy);
  assert.deepEqual(diary.entries.j_a.snapshot, {title: 'The Matrix', year: 1999, posterPath: JOURNAL_COVER, slug: '', backdropPath: backdrop, rating: 8.7, genres: ['Action']});
  assert.equal(diary.entries.j_a.rating, 9);
  assert.deepEqual(diary.entries.j_b.snapshot.genres, ['Action', 'Sci-Fi']);
  const recent = convertHistory(history, legacy);
  assert.equal(recent.entries['movie:555']?.snapshot.rating, 6.4);
  assert.equal(recent.entries['movie:8462']?.snapshot.rating, 9.9);
  assert.equal(recent.entries['movie:8462']?.snapshot.backdropPath, backdrop);
  const lists = convertCollections(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, legacy);
  assert.deepEqual(lists.lists.c_fav.items['movie:8462']?.snapshot?.genres, ['Action', 'Sci-Fi']);
});

test('safe v1 poster URLs carry over and unsafe or reserved hosts never do', () => {
  const legacy = index();
  const watchlist = convertWatchlist({items: parseWatchlistItems(WATCHLIST) ?? [], marks: {}}, legacy);
  const diary = convertJournal(parseJournal(JOURNAL) ?? {entries: {}, clearedAt: 0}, legacy);
  const recent = convertHistory(parseHistory(HISTORY) ?? {entries: [], removed: {}, clearedAt: 0}, legacy);
  const lists = convertCollections(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, legacy);
  assert.equal(watchlist.entries['movie:8462']?.snapshot.posterPath, COVER);
  assert.equal(diary.entries.j_a.snapshot.posterPath, JOURNAL_COVER);
  assert.equal(diary.entries.j_b.snapshot.posterPath, COVER);
  assert.equal(recent.entries['movie:8462']?.snapshot.posterPath, HISTORY_COVER);
  assert.equal(recent.entries['tv:944947']?.snapshot.posterPath, null);
  assert.equal(lists.lists.c_fav.items['movie:8462']?.snapshot?.posterPath, COVER);
  for (const output of [watchlist, diary, recent, lists]) assert.equal(/example\.invalid/.test(JSON.stringify(output)), false);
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
    id: 'w1_321', key: 'movie:321', snapshot: {title: 'Title unavailable', year: null, posterPath: null, slug: ''},
    watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 60, updatedAt: 60, deletedAt: 0,
  });
});

test('collections become lists with the same ids, removed ones minimal, and memberships keep their marks', () => {
  const lists = convertCollections(parseLibrary(LIBRARY) ?? {watched: {}, collections: {}, memberships: {}, clearedAt: 0}, index());
  assert.deepEqual(liveLists(lists).map((list) => [list.id, list.name]), [['c_fav', 'Date night']]);
  assert.deepEqual(liveItems(lists.lists.c_fav).map((item) => item.key), ['movie:8462']);
  assert.equal(lists.lists.c_fav.items['movie:321']?.value, false);
  assert.deepEqual(lists.lists.c_old, {id: 'c_old', name: 'Removed list', createdAt: 30, updatedAt: 30, removedAt: 35, items: {}});
  assert.equal(lists.clearedAt, 5);
});

test('history becomes recent entries with movie ids and show numbers as direct keys', () => {
  const legacy = index();
  assert.equal(historyKey('show:944947'), 'tv:944947');
  assert.equal(historyKey('show:0069658'), 'tv:69658');
  assert.equal(historyKey('show:tt0903747'), 'tv:903747');
  assert.equal(historyKey('movie:8462'), 'movie:8462');
  assert.equal(historyKey('anime:1'), null);
  assert.equal(historyKey('show:0000000'), null);
  assert.equal(showKeyFor('0944947'), 'tv:944947');
  const recent = convertHistory(parseHistory(HISTORY) ?? {entries: [], removed: {}, clearedAt: 0}, legacy);
  assert.deepEqual(liveRecent(recent).map((entry) => entry.key), ['movie:8462', 'tv:944947']);
  assert.equal(recent.entries['movie:8462']?.snapshot.title, 'The Matrix');
  assert.equal(recent.entries['tv:944947']?.snapshot.title, 'Game of Thrones');
  assert.deepEqual(recent.removed, {'movie:12': 15});
});

test('local settings become stamped preferences with the tmdb prefix stripped', () => {
  const settings = parseLocalSettings({
    theme: 'light',
    watchRegion: 'IN',
    streamingServices: JSON.stringify({IN: ['tmdb:8', 'tmdb:8', 'netflix', 'tmdb:119'], in: ['tmdb:1']}),
    historyPaused: 'true',
    playback: JSON.stringify({autoplayTrailers: true, trailerCaptions: true}),
    browseDefaults: JSON.stringify({sort_by: 'seeds', order_by: 'asc', quality: '2160p', genre: '', minimum_rating: 7}),
    notify: JSON.stringify({dailyPicks: false, dailyHour: 21, quality: '', minimumRating: 6, genre: 'horror', quietHours: true, quietStartHour: 23, quietEndHour: 7, perTitle: true}),
  });
  const state = convertPreferences(settings, 777);
  assert.deepEqual(state.values, {
    theme: 'light', accent: 'default', region: 'IN', services: {IN: [8, 119]}, recentPaused: true, trailerCaptions: true,
    browseDefaults: {genre: null, quality: '2160p', minimumRating: 7, sort: 'seeds', order: 'asc'},
    alerts: {dailyPicks: false, dailyHour: 21, quality: null, minimumRating: 6, genre: 'horror', quietHours: true, quietStartHour: 23, quietEndHour: 7, perTitle: true},
  });
  assert.deepEqual(state.stamps, {theme: 777, accent: 0, region: 777, services: 777, recentPaused: 777, trailerCaptions: 777, browseDefaults: 777, alerts: 777});
  assert.deepEqual(convertPreferences(parseLocalSettings({watchRegion: ''}), 1).values.region, null);
  assert.deepEqual(convertPreferences(parseLocalSettings({}), 1).stamps, {theme: 0, accent: 0, region: 0, services: 0, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0});
  assert.deepEqual(convertPreferences(parseLocalSettings({notify: JSON.stringify({dailyHour: 25, quality: '4K', genre: 'Horror', minimumRating: 7.5})}), 1).values.alerts,
    {...DEFAULT_ALERT_PREFERENCES, minimumRating: 7.5});
  assert.equal(parseLocalSettings({notify: 'not json'}).alerts, undefined);
  assert.deepEqual(convertPreferences(parseLocalSettings({browseDefaults: JSON.stringify({sort_by: 'popular', genre: 'anime', minimum_rating: 12})}), 1).values.browseDefaults,
    {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'});
});

test('synced v1 preferences keep only the fields v2 still has, browse defaults included', () => {
  const parsed = parseSyncedPreferences(JSON.stringify({theme: 'system', watchRegion: 'US', streamingServices: {US: ['tmdb:15']}, historyPaused: false,
    browseDefaults: {sort_by: 'seeds', genre: 'sci-fi'}, playback: {trailerCaptions: false, miniPlayer: true}, notify: {dailyPicks: false, quality: '1080p'}}));
  assert.deepEqual(parsed, {
    theme: 'system', watchRegion: 'US', streamingServices: {US: [15]}, historyPaused: false, trailerCaptions: false,
    browseDefaults: {genre: 'sci-fi', quality: null, minimumRating: 0, sort: 'seeds', order: 'desc'},
    alerts: {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false, quality: '1080p'},
  });
});

test('the v1 alerts switch reads as on unless it is exactly false, and absent means no value', () => {
  assert.equal(parseV1NotificationsEnabled('false'), false);
  assert.equal(parseV1NotificationsEnabled('true'), true);
  assert.equal(parseV1NotificationsEnabled('yes'), true);
  assert.equal(parseV1NotificationsEnabled(undefined), null);
});

test('privacy choices pass the v1 validity check before they carry over', () => {
  const valid = {adultConfirmed: true, analytics: true, youtube: false, updatedAt: '2026-10-01T10:00:00.000Z', noticeVersion: '2026-09-25-v2'};
  const parsed = parsePrivacyChoices(JSON.stringify(valid));
  assert.ok(parsed);
  assert.equal(parsed.adultConfirmed, true);
  assert.deepEqual(convertConsent(parsed), {analytics: true, youtube: false, noticeVersion: '2026-09-25-v2', decidedAt: '2026-10-01T10:00:00.000Z'});
  assert.equal(parsePrivacyChoices(JSON.stringify({...valid, adultConfirmed: false, analytics: false}))?.adultConfirmed, false);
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
