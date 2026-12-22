const assert = require('node:assert/strict');
const {test} = require('node:test');
const {fixedClock, libraryMocks, memoryKv, spy} = require('../testing/library.cjs');

const RUNNER = 'src/features/library/legacy/legacyRunner.ts';
const STATUS = 'src/features/library/legacy/resolveLegacy.ts';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 1, 12);
const IMAGE = 'https://img.example.invalid';
const COVERS = 'https://images.filmhost.net/assets/images/movies';
const MATRIX_COVER = `${COVERS}/the_matrix_1999/medium-cover.jpg`;
const JOURNAL_COVER = `${COVERS}/journal/large-cover.jpg`;
const HISTORY_COVER = `${COVERS}/the_matrix_1999/small-cover.jpg`;

const MATRIX = {id: 8462, imdbCode: 'tt0133093', title: 'The Matrix', year: 1999, posterUrls: [`${IMAGE}/m.jpg`, MATRIX_COVER], thumbnailUrls: [`${IMAGE}/t.jpg`], torrents: [{hash: 'abc'}]};
const HEAT = {id: 77, imdbCode: '', title: 'Heat', year: 1995, backgroundImageUrl: `${IMAGE}/h.jpg`};

function journal(entries, clearedAt = 0) {
  return JSON.stringify({version: 1, clearedAt, entries});
}

function journalEntry(id, movieId, title, watchedOn, updatedAt, extra = {}) {
  return {id, movie: {id: movieId, title, year: 2000, runtimeMinutes: 100, genres: ['Drama'], posterUrl: id === 'j_a' ? JOURNAL_COVER : `${IMAGE}/j.jpg`}, watchedOn, rating: 8, note: `Note ${id}`, updatedAt, deletedAt: 0, ...extra};
}

function library({watched = {}, collections = {}, memberships = {}, clearedAt = 0} = {}) {
  return JSON.stringify({version: 1, watched, collections, memberships, clearedAt});
}

const DELETED_KEYS = [
  'settings:notifications', 'settings:confirmWatchlistRemoval', 'settings:notify',
  'watchlist:funnel_saved_milestones_v1', 'library:mutationBlocked', 'purchases:app_user_id',
  'nudge:state', 'nudge:discovery_dismissed', 'nudge:first_home_visit',
  'streaming:tmdb-availability-v1', 'streaming:tmdb-catalog-v1', 'streaming:tmdb-regions-v1',
  'availability-alerts:device', 'availability-alerts:owner', 'availability-alerts:country', 'availability-alerts:consent',
  'new-movies:daily-pick-ledger', 'new-movies:daily-pick-history', 'new-movies:daily-last-active-date', 'new-movies:last-run-date',
  'new-movies:cached-ids', 'new-movies:query-signature', 'new-movies:notification-catalog:1080p',
  'notification-delivery:last-daily-date', 'notification-delivery:last-arrival-id',
];

function v1Device(overrides = {}) {
  const values = {
    'privacy:choices': JSON.stringify({adultConfirmed: true, analytics: true, youtube: false, updatedAt: '2026-10-01T10:00:00.000Z', noticeVersion: '2026-09-25-v2'}),
    'settings:theme': 'light',
    'settings:watchRegion': 'IN',
    'settings:streamingServices': JSON.stringify({IN: ['tmdb:8', 'tmdb:119', 'bad'], XX1: ['tmdb:2']}),
    'settings:historyPaused': 'true',
    'settings:playback': JSON.stringify({trailerCaptions: true, autoplay: false}),
    'settings:browseDefaults': JSON.stringify({sort_by: 'seeds', order_by: 'asc', quality: '2160p', genre: 'sci-fi', minimum_rating: 6}),
    'watchlist:items': JSON.stringify([MATRIX, HEAT]),
    'sync:watchlistMarks': JSON.stringify({version: 2, items: [], marks: {8462: {at: NOW - 5 * DAY, deleted: false}, 999: {at: NOW - 4 * DAY, deleted: true}}}),
    'library:state': library({
      watched: {8462: {at: NOW - 10 * DAY, value: true}, 4321: {at: NOW - 9 * DAY, value: true}},
      collections: {c_fav: {name: 'Favourites', updatedAt: NOW - 8 * DAY, removedAt: 0}, c_gone: {name: 'Gone', updatedAt: NOW - 8 * DAY, removedAt: NOW - 7 * DAY}},
      memberships: {c_fav: {8462: {at: NOW - 8 * DAY, value: true}, 77: {at: NOW - 8 * DAY, value: true}}},
    }),
    'history:state': JSON.stringify({version: 1, clearedAt: 0, removed: {'movie:12': NOW - 3 * DAY}, entries: [
      {key: 'movie:8462', title: 'The Matrix', watchedAt: NOW - 2 * DAY, imageUrl: HISTORY_COVER},
      {key: 'show:944947', title: 'Game of Thrones', watchedAt: NOW - DAY, imageUrl: `${IMAGE}/show.jpg`},
    ]}),
    'journal:account:A': journal({j_a: journalEntry('j_a', 8462, 'The Matrix', '2026-11-02', NOW - 6 * DAY), j_b: journalEntry('j_b', 8462, 'The Matrix', '2026-11-20', NOW - 2 * DAY)}),
    'search:search.recents': JSON.stringify(['matrix', 'Heat', 'MATRIX']),
    'purchases:ads_removed:v2:A': JSON.stringify({adsRemoved: true, expiresAt: null}),
    'sync:linkedUid': 'A',
    'sync:preferencesUpdatedAt': String(NOW - 20 * DAY),
    'sync:lastSyncedAt': String(NOW - DAY),
  };
  for (const key of DELETED_KEYS) values[key] = 'x';
  return {...values, ...overrides};
}

function device(initial, options = {}) {
  const kv = memoryKv({initial, failWrites: options.failWrites});
  const clock = fixedClock(options.now ?? NOW);
  const postResolve = spy(options.postResolve ?? (async () => ({v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: []}})));
  const network = {online: true};
  const env = libraryMocks({kv, clock, extra: {
    '@/core/api/endpoints': {postResolve},
    '@/core/platform/network': {isOnline: () => network.online, subscribeOnline: () => () => undefined},
    '@/core/platform/appState': {subscribeForeground: () => () => undefined},
  }});
  const runner = env.load(RUNNER);
  return {...env, runner, postResolve, network};
}

function value(kv, key) {
  const text = kv.data.get(key);
  return text === undefined ? null : JSON.parse(text).d;
}

function v2Values(kv) {
  return Object.fromEntries([...kv.data.entries()].filter(([key]) => key.startsWith('v2.')).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function liveDiary(kv) {
  return Object.values(value(kv, 'v2.library.diary').state.entries).filter((entry) => entry.deletedAt === 0);
}

test('1. every v1 source is read and only the removed-feature and cache keys are deleted', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  for (const key of DELETED_KEYS) assert.equal(env.kv.data.has(key), false, key);
  for (const key of ['journal:account:A', 'sync:linkedUid', 'library:state', 'watchlist:items', 'purchases:ads_removed:v2:A', 'privacy:choices', 'sync:lastSyncedAt', 'settings:browseDefaults']) {
    assert.equal(env.kv.data.has(key), true, key);
  }
  assert.deepEqual(value(env.kv, 'v2.consent'), {analytics: true, youtube: false, noticeVersion: '2026-09-25-v2', decidedAt: '2026-10-01T10:00:00.000Z'});
  const prefs = value(env.kv, 'v2.prefs');
  assert.deepEqual([prefs.values.theme, prefs.values.region, prefs.values.services, prefs.values.recentPaused, prefs.values.trailerCaptions], ['light', 'IN', {IN: [8, 119]}, true, true]);
  assert.deepEqual(prefs.values.browseDefaults, {genre: 'sci-fi', quality: '2160p', minimumRating: 6, sort: 'seeds', order: 'asc'});
  assert.equal(prefs.stamps.theme, NOW - 20 * DAY);
  assert.equal(prefs.stamps.browseDefaults, NOW - 20 * DAY);
  assert.equal(prefs.stamps.accent, 0);
  assert.deepEqual(value(env.kv, 'v2.search.recent'), {terms: ['matrix', 'Heat']});
  assert.deepEqual(Object.keys(value(env.kv, 'v2.library.watchlist').state.entries).sort(), ['movie:77', 'movie:8462']);
  assert.deepEqual(value(env.kv, 'v2.library.watchlist').state.removed, {'movie:999': NOW - 4 * DAY});
  assert.deepEqual(Object.keys(value(env.kv, 'v2.library.recent').state.entries).sort(), ['movie:8462', 'tv:944947']);
  const lists = value(env.kv, 'v2.library.lists').state.lists;
  assert.deepEqual(Object.keys(lists.c_fav.items).sort(), ['movie:77', 'movie:8462']);
  assert.deepEqual([lists.c_gone.name, lists.c_gone.removedAt > 0], ['Removed list', true]);
  assert.deepEqual(value(env.kv, 'v2.library.owner'), {uid: 'A', settled: false});
  const migration = value(env.kv, 'v2.migration');
  assert.deepEqual([migration.localV1, migration.completedAt, migration.v1CleanupAt], ['done', NOW, NOW + 30 * DAY]);
});

test('a device without v1 keys records none and touches nothing else', () => {
  const env = device({'v2.ui.title': JSON.stringify({v: 1, d: {signInHintShown: true}})});
  env.runner.migrateLocalNow();
  assert.equal(value(env.kv, 'v2.migration').localV1, 'none');
  assert.deepEqual([...env.kv.data.keys()].sort(), ['v2.migration', 'v2.ui.title']);
});

test('2. running phase A again yields byte-identical v2 values', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const first = v2Values(env.kv);
  const again = device({...first, ...Object.fromEntries([...env.kv.data.entries()].filter(([key]) => !key.startsWith('v2.')))});
  again.kv.data.set('v2.migration', JSON.stringify({v: 1, d: {...value(env.kv, 'v2.migration'), localV1: 'pending'}}));
  again.runner.migrateLocalNow();
  assert.deepEqual(v2Values(again.kv), first);
  const writes = env.kv.writes.length;
  for (let killedAfter = 0; killedAfter < writes; killedAfter += 1) {
    const killed = device(v1Device(), {failWrites: (_key, count) => count > killedAfter});
    killed.runner.migrateLocalNow();
    assert.equal(value(killed.kv, 'v2.migration'), null, `killed after write ${killedAfter}`);
    const restarted = device(Object.fromEntries(killed.kv.data));
    restarted.runner.migrateLocalNow();
    assert.deepEqual(v2Values(restarted.kv), first, `killed after write ${killedAfter}`);
  }
});

test('3. a watchlist item and a journal entry for the same v1 id share one movie key', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const keys = new Set(liveDiary(env.kv).filter((entry) => entry.id.startsWith('j_')).map((entry) => entry.key));
  assert.deepEqual([...keys], ['movie:8462']);
  assert.ok(value(env.kv, 'v2.library.watchlist').state.entries['movie:8462']);
});

test('4. safe v1 poster URLs carry over while unsafe image hosts and release data never reach v2', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  assert.equal(value(env.kv, 'v2.library.watchlist').state.entries['movie:8462'].snapshot.posterPath, MATRIX_COVER);
  assert.equal(value(env.kv, 'v2.library.watchlist').state.entries['movie:77'].snapshot.posterPath, null);
  assert.equal(liveDiary(env.kv).find((entry) => entry.id === 'j_a').snapshot.posterPath, JOURNAL_COVER);
  assert.equal(liveDiary(env.kv).find((entry) => entry.id === 'j_b').snapshot.posterPath, MATRIX_COVER);
  assert.equal(value(env.kv, 'v2.library.recent').state.entries['movie:8462'].snapshot.posterPath, HISTORY_COVER);
  assert.equal(value(env.kv, 'v2.library.recent').state.entries['tv:944947'].snapshot.posterPath, null);
  assert.equal(value(env.kv, 'v2.library.lists').state.lists.c_fav.items['movie:8462'].snapshot.posterPath, MATRIX_COVER);
  for (const [key, text] of Object.entries(v2Values(env.kv))) {
    assert.equal(text.includes(IMAGE), false, key);
    assert.equal(text.includes('torrent'), false, key);
  }
});

test('5. a watched mark plus a journal entry for the same movie keep only the journal entries', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const ids = liveDiary(env.kv).map((entry) => entry.id).sort();
  assert.deepEqual(ids, ['j_a', 'j_b', 'w1_4321']);
  const rewatch = liveDiary(env.kv).find((entry) => entry.id === 'j_b');
  assert.equal(rewatch.rewatch, true);
  const mark = liveDiary(env.kv).find((entry) => entry.id === 'w1_4321');
  assert.deepEqual([mark.watchedOn, mark.rating, mark.note, mark.snapshot.title], [null, null, '', 'Title unavailable']);
});

const MATRIX_RESOLVED = {key: 'movie:603', slug: 'the-matrix', title: 'The Matrix', year: 1999, posterPath: null, imdbId: 'tt0133093'};
const UNTITLED = {title: 'Heat', year: 1995, posterPath: null, slug: ''};

function legacyLibrary(entries) {
  return {
    'v2.library.watchlist': JSON.stringify({v: 1, d: {rev: 1, state: {entries, removed: {}}}}),
    'v2.migration': JSON.stringify({v: 1, d: {localV1: 'done', completedAt: NOW - DAY, resolutions: {}, v1CleanupAt: null, noticeShown: false}}),
  };
}

test('6. converted v1 libraries carry no legacy keys, so the resolver has nothing to send', async () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const before = JSON.stringify(env.runner.currentSections());
  for (const key of ['v1:', 'imdb:']) assert.equal(before.includes(`"${key}`), false, key);
  await env.runner.runLegacyResolution();
  assert.equal(env.postResolve.calls.length, 0);
  assert.equal(JSON.stringify(env.runner.currentSections()), before);
  assert.deepEqual(env.track.calls, []);
});

test('7. failures back off 1 h, 6 h, 24 h, 72 h, then 7 days apart and never become final; only null is final', async () => {
  let answer = 'fail';
  const env = device(legacyLibrary({'v1:77': {addedAt: NOW - DAY, snapshot: UNTITLED}}), {postResolve: async (request) => (
    answer === 'fail' ? {v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: request.v1.map((candidate) => candidate.id)}}
      : {v: 2, imdb: {}, v1: {77: null}, failed: {imdb: [], v1: []}}
  )});
  env.runner.migrateLocalNow();
  const gaps = [];
  for (let attempt = 1; attempt <= 7; attempt += 1) {
    await env.runner.runLegacyResolution();
    const record = value(env.kv, 'v2.migration').resolutions['v1:77'];
    assert.deepEqual([record.unresolved, record.final, record.attempts], [true, false, attempt]);
    gaps.push(record.nextAttemptAt - env.clock.clock.time);
    env.clock.clock.time = record.nextAttemptAt - 1;
    await env.runner.runLegacyResolution();
    assert.equal(value(env.kv, 'v2.migration').resolutions['v1:77'].attempts, attempt);
    env.clock.clock.time = record.nextAttemptAt;
  }
  assert.deepEqual(gaps, [HOUR, 6 * HOUR, DAY, 3 * DAY, 7 * DAY, 7 * DAY, 7 * DAY]);
  env.network.online = false;
  await env.runner.runLegacyResolution();
  assert.equal(value(env.kv, 'v2.migration').resolutions['v1:77'].attempts, 7);
  env.network.online = true;
  answer = 'null';
  await env.runner.runLegacyResolution();
  assert.deepEqual(value(env.kv, 'v2.migration').resolutions['v1:77'], {unresolved: true, attempts: 8, nextAttemptAt: env.clock.clock.time, final: true});
  assert.equal(env.runner.currentSections().watchlist.entries['v1:77'].snapshot.title, 'Heat');
  const calls = env.postResolve.calls.length;
  await env.runner.runLegacyResolution();
  assert.equal(env.postResolve.calls.length, calls);
  env.runner.retryLegacyNow();
  await env.runner.runLegacyResolution();
  assert.ok(env.postResolve.calls.length > calls);
});

test('a network error backs off the whole batch without ever making it final', async () => {
  const env = device(legacyLibrary({'v1:77': {addedAt: NOW - DAY, snapshot: UNTITLED}, 'imdb:tt0133093': {addedAt: NOW - DAY, snapshot: {...UNTITLED, title: 'The Matrix'}}}), {postResolve: async () => {
    throw new TypeError('Network request failed');
  }});
  env.runner.migrateLocalNow();
  await env.runner.runLegacyResolution();
  const resolutions = value(env.kv, 'v2.migration').resolutions;
  assert.deepEqual(Object.keys(resolutions).sort(), ['imdb:tt0133093', 'v1:77']);
  for (const record of Object.values(resolutions)) assert.deepEqual([record.final, record.attempts, record.nextAttemptAt], [false, 1, NOW + HOUR]);
  assert.equal(env.track.calls[0][0].params.result, 'failed');
});

test('a legacy key that still resolves is rekeyed in place and keeps its date', async () => {
  const env = device(legacyLibrary({'imdb:tt0133093': {addedAt: NOW - 5 * DAY, snapshot: {...UNTITLED, title: 'The Matrix'}}}), {postResolve: async (request) => ({
    v: 2, imdb: Object.fromEntries(request.imdb.map((code) => [code, MATRIX_RESOLVED])), v1: {}, failed: {imdb: [], v1: []},
  })});
  env.runner.migrateLocalNow();
  await env.runner.runLegacyResolution();
  const sections = env.runner.currentSections();
  assert.equal(sections.watchlist.entries['imdb:tt0133093'], undefined);
  assert.equal(sections.watchlist.entries['movie:603'].addedAt, NOW - 5 * DAY);
  assert.equal(env.track.calls[0][0].params.resolved, 1);
});

test('8. corrupt JSON in one v1 key does not stop the others', () => {
  const env = device(v1Device({'watchlist:items': '{not json', 'library:state': '[]', 'privacy:choices': 'nope'}));
  env.runner.migrateLocalNow();
  assert.equal(value(env.kv, 'v2.migration').localV1, 'done');
  assert.deepEqual(value(env.kv, 'v2.library.watchlist').state, {entries: {}, removed: {'movie:999': NOW - 4 * DAY}});
  assert.equal(value(env.kv, 'v2.consent'), null);
  assert.deepEqual(liveDiary(env.kv).map((entry) => entry.id).sort(), ['j_a', 'j_b']);
  assert.ok(value(env.kv, 'v2.library.recent'));
  assert.equal(env.kv.data.get('watchlist:items'), '{not json');
});

test('9. a failed write at any step leaves the marker unset and the next run reaches the same state', () => {
  const clean = device(v1Device());
  clean.runner.migrateLocalNow();
  const expected = v2Values(clean.kv);
  const writes = clean.kv.writes.length;
  assert.ok(writes >= 9);
  for (let failAt = 1; failAt <= writes; failAt += 1) {
    const kv = memoryKv({initial: v1Device(), failWrites: (_key, count) => count === failAt});
    const first = device(Object.fromEntries(kv.data), {failWrites: (_key, count) => count === failAt});
    first.runner.migrateLocalNow();
    const migration = value(first.kv, 'v2.migration');
    if (failAt < writes) assert.equal(migration, null, `write ${failAt}`);
    const retry = device(Object.fromEntries(first.kv.data));
    retry.runner.migrateLocalNow();
    assert.deepEqual(v2Values(retry.kv), expected, `write ${failAt}`);
  }
});

test('10. on a multi-account device the owner fills the sections and other accounts go to their stash', () => {
  const env = device(v1Device({
    'journal:account:B': journal({j_x: journalEntry('j_x', 555, 'Only B', '2026-10-10', NOW - 30 * DAY)}),
    'sync:libraryAccount:B': library({collections: {c_b: {name: 'B list', updatedAt: NOW - 30 * DAY, removedAt: 0}}, memberships: {c_b: {555: {at: NOW - 30 * DAY, value: true}}}, watched: {600: {at: NOW - 30 * DAY, value: true}}}),
    'journal:account:C': journal({j_c: journalEntry('j_c', 1, 'Deleted account', '2026-10-10', NOW - 30 * DAY)}),
    'journal:deleted:C': 'true',
  }));
  env.runner.migrateLocalNow();
  assert.deepEqual(liveDiary(env.kv).map((entry) => entry.id).sort(), ['j_a', 'j_b', 'w1_4321']);
  const stash = value(env.kv, 'v2.stash.B');
  assert.deepEqual(Object.keys(stash.diary.entries).sort(), ['j_x', 'w1_600']);
  assert.equal(stash.diary.entries.j_x.key, 'movie:555');
  assert.deepEqual(Object.keys(stash.lists.lists), ['c_b']);
  assert.equal(stash.savedAt, NOW);
  assert.equal(value(env.kv, 'v2.stash.C'), null);
  assert.equal(value(env.kv, 'v2.stash.A'), null);
  for (const key of ['journal:account:A', 'journal:account:B', 'sync:libraryAccount:B', 'journal:account:C', 'journal:deleted:C']) assert.ok(env.kv.data.has(key), key);
});

test('a deleted owner account carries its deleted flag into the sync record', () => {
  const env = device(v1Device({'sync:deletedAccount:A': 'true'}));
  env.runner.migrateLocalNow();
  assert.equal(value(env.kv, 'v2.sync.A').deleted, true);
});

test('11. a pending library transition names the owner and supplies its library', () => {
  const env = device(v1Device({
    'sync:libraryUid': 'B',
    'sync:libraryTransition': JSON.stringify({uid: 'T', state: library({collections: {c_t: {name: 'Transition list', updatedAt: NOW - DAY, removedAt: 0}}})}),
  }));
  env.runner.migrateLocalNow();
  assert.deepEqual(value(env.kv, 'v2.library.owner'), {uid: 'T', settled: false});
  assert.deepEqual(Object.keys(value(env.kv, 'v2.library.lists').state.lists), ['c_t']);
  assert.ok(value(env.kv, 'v2.stash.A'));
});

test('12. the same watched mark gets the same id and movie key on two devices', () => {
  const markOnly = {'library:state': library({watched: {8462: {at: NOW - 10 * DAY, value: true}}})};
  const phone = device(markOnly);
  const browser = device(markOnly);
  phone.runner.migrateLocalNow();
  browser.runner.migrateLocalNow();
  assert.deepEqual(liveDiary(phone.kv).map((entry) => [entry.id, entry.key]), [['w1_8462', 'movie:8462']]);
  assert.deepEqual(liveDiary(browser.kv).map((entry) => [entry.id, entry.key]), [['w1_8462', 'movie:8462']]);
});

test('13. after the catalog epoch clears the old v2 state, phase A runs again once from the v1 backup', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const first = v2Values(env.kv);
  const wiped = Object.fromEntries([...env.kv.data.entries()].filter(([key]) => !key.startsWith('v2.library.') && key !== 'v2.migration'));
  const again = device(wiped);
  again.runner.migrateLocalNow();
  assert.deepEqual(Object.keys(value(again.kv, 'v2.library.watchlist').state.entries).sort(), ['movie:77', 'movie:8462']);
  assert.equal(value(again.kv, 'v2.migration').localV1, 'done');
  const writes = again.kv.writes.length;
  again.runner.migrateLocalNow();
  assert.equal(again.kv.writes.length, writes);
  assert.deepEqual(v2Values(again.kv)['v2.library.watchlist'], first['v2.library.watchlist']);
});

test('the v1 backup is removed at v1CleanupAt and not before', () => {
  const env = device(v1Device());
  env.runner.migrateLocalNow();
  const later = device(Object.fromEntries(env.kv.data), {now: NOW + 30 * DAY - 1});
  later.runner.migrateLocalNow();
  assert.ok(later.kv.data.has('journal:account:A'));
  const due = device(Object.fromEntries(later.kv.data), {now: NOW + 30 * DAY});
  due.runner.migrateLocalNow();
  assert.deepEqual([...due.kv.data.keys()].filter((key) => !key.startsWith('v2.')), ['purchases:ads_removed:v2:A']);
  assert.equal(value(due.kv, 'v2.migration').v1CleanupAt, null);
});

test('the banner waits until nothing is pending and counts only final unmatched titles', () => {
  const env = libraryMocks();
  const {legacyStatus} = env.load(STATUS);
  const sections = {
    watchlist: {entries: {'v1:1': {addedAt: 1, snapshot: {title: 'A', year: null, posterPath: null, slug: ''}}, 'movie:2': {addedAt: 2, snapshot: {title: 'B', year: null, posterPath: null, slug: ''}}}, removed: {}},
    diary: {entries: {}, clearedAt: 0},
    lists: {lists: {}, clearedAt: 0},
    recent: {entries: {'imdb:tt0000001': {viewedAt: 1, snapshot: {title: 'C', year: null, posterPath: null, slug: ''}}}, removed: {}, clearedAt: 0},
  };
  const base = {localV1: 'done', completedAt: 1, v1CleanupAt: 2, noticeShown: false};
  assert.deepEqual(legacyStatus(sections, {...base, resolutions: {}}), {unresolved: 0, pending: 2});
  assert.deepEqual(legacyStatus(sections, {...base, resolutions: {'v1:1': {unresolved: true, attempts: 1, nextAttemptAt: 0, final: true}, 'imdb:tt0000001': {unresolved: true, attempts: 1, nextAttemptAt: 5, final: false}}}), {unresolved: 1, pending: 1});
  assert.deepEqual(legacyStatus(sections, {...base, resolutions: {'v1:1': {unresolved: true, attempts: 1, nextAttemptAt: 0, final: true}, 'imdb:tt0000001': MATRIX_RESOLVED}}), {unresolved: 1, pending: 0});
});
