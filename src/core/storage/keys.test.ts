import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PreferencesSectionState} from '@/core/domain/preferences';
import type {TitleSnapshot} from '@/core/domain/library';
import type {Codec} from './json';
import {readValue, writeValue} from './json';
import type {KeyValueStore} from './kv';
import {CATALOG_EPOCH, CODECS, KEY_PREFIXES, KEYS} from './keys';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & {data: Map<string, string>} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}

function roundTrip<T>(codec: Codec<T>, value: T): T | null {
  const store = memoryStore();
  assert.equal(writeValue(store, 'v2.probe', codec, value), true);
  return readValue(store, 'v2.probe', codec);
}

function decodeData<T>(codec: Codec<T>, data: unknown): T | null {
  return readValue(memoryStore({'v2.probe': JSON.stringify({v: codec.version, d: data})}), 'v2.probe', codec);
}

const matrix: TitleSnapshot = {title: 'The Matrix', year: 1999, posterPath: 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/medium-cover.jpg', slug: 'the-matrix'};
const legacy: TitleSnapshot = {title: 'Title unavailable', year: null, posterPath: null, slug: ''};

const prefs: PreferencesSectionState = {
  values: {
    theme: 'light', accent: 'accent2', region: 'IN', services: {IN: [8, 119], US: [9]}, recentPaused: true, trailerCaptions: true,
    browseDefaults: {genre: 'action', quality: '1080p', minimumRating: 6, sort: 'year', order: 'asc'},
    alerts: {dailyPicks: false, dailyHour: 8, quality: null, minimumRating: 6.5, genre: 'drama', quietHours: true, quietStartHour: 23, quietEndHour: 6, perTitle: true},
  },
  stamps: {theme: 10, accent: 11, region: 12, services: 13, recentPaused: 14, trailerCaptions: 15, browseDefaults: 16, alerts: 17},
};

test('the key catalogue names every A5.2 key exactly', () => {
  assert.deepEqual({
    prefs: KEYS.prefs,
    consent: KEYS.consent,
    welcome: KEYS.welcome,
    detectedRegion: KEYS.detectedRegion,
    recentSearches: KEYS.recentSearches,
    watchlist: KEYS.watchlist,
    diary: KEYS.diary,
    lists: KEYS.lists,
    recent: KEYS.recent,
    libraryOwner: KEYS.libraryOwner,
    syncState: KEYS.syncState('uid123'),
    stash: KEYS.stash('uid123'),
    migration: KEYS.migration,
    homeCache: KEYS.homeCache,
    referenceCache: KEYS.referenceCache,
    catalogEpoch: KEYS.catalogEpoch,
    imageHost: KEYS.imageHost,
    titleUi: KEYS.titleUi,
    libraryUi: KEYS.libraryUi,
    alerts: KEYS.alerts,
    plusEntitlement: KEYS.plusEntitlement,
    adsLastShownAt: KEYS.adsLastShownAt,
  }, {
    prefs: 'v2.prefs',
    consent: 'v2.consent',
    welcome: 'v2.welcome',
    detectedRegion: 'v2.region.detected',
    recentSearches: 'v2.search.recent',
    watchlist: 'v2.library.watchlist',
    diary: 'v2.library.diary',
    lists: 'v2.library.lists',
    recent: 'v2.library.recent',
    libraryOwner: 'v2.library.owner',
    syncState: 'v2.sync.uid123',
    stash: 'v2.stash.uid123',
    migration: 'v2.migration',
    homeCache: 'v2.cache.home',
    referenceCache: 'v2.cache.reference',
    catalogEpoch: 'v2.catalog.epoch',
    imageHost: 'v2.image.host',
    titleUi: 'v2.ui.title',
    libraryUi: 'v2.ui.library',
    alerts: 'v2.alerts',
    plusEntitlement: 'plus.entitlement.v1',
    adsLastShownAt: 'ads.lastShownAt',
  });
});

test('scoped keys share their prefixes and reject empty or malformed scopes', () => {
  assert.ok(KEYS.syncState('a').startsWith(KEY_PREFIXES.syncState));
  assert.ok(KEYS.stash('a').startsWith(KEY_PREFIXES.stash));
  assert.ok(KEYS.homeCache.startsWith(KEY_PREFIXES.cache));
  assert.ok(KEYS.referenceCache.startsWith(KEY_PREFIXES.cache));
  assert.throws(() => KEYS.syncState(''), RangeError);
  assert.throws(() => KEYS.stash(''), RangeError);
});

test('only the caches use the evictable prefix and every envelope key is a v2 key', () => {
  const fixed = Object.values(KEYS).filter((value): value is string => typeof value === 'string');
  assert.equal(new Set(fixed).size, fixed.length);
  const cached = fixed.filter((key) => key.startsWith(KEY_PREFIXES.cache));
  assert.deepEqual(cached, ['v2.cache.home', 'v2.cache.reference']);
  assert.equal(KEYS.catalogEpoch.startsWith(KEY_PREFIXES.cache), false);
  for (const name of Object.keys(CODECS) as (keyof typeof CODECS)[]) {
    assert.equal(CODECS[name].version, 1, name);
    const key = KEYS[name];
    const resolved = typeof key === 'function' ? key('uid123') : key;
    assert.ok(resolved.startsWith('v2.'), name);
  }
  for (const raw of [KEYS.plusEntitlement, KEYS.adsLastShownAt]) {
    assert.equal(raw.startsWith('v2.'), false, raw);
  }
});

test('valid values round-trip through every codec unchanged', () => {
  const cases: [string, Codec<never>, unknown][] = [
    ['prefs', CODECS.prefs as Codec<never>, prefs],
    ['consent', CODECS.consent as Codec<never>, {analytics: true, youtube: false, noticeVersion: 'v3', decidedAt: '2026-11-26T10:00:00.000Z'}],
    ['welcome', CODECS.welcome as Codec<never>, {confirmedAt: '2026-12-23T09:30:00.000Z'}],
    ['detectedRegion', CODECS.detectedRegion as Codec<never>, {code: 'IN', source: 'geo', at: 1764150000000}],
    ['recentSearches', CODECS.recentSearches as Codec<never>, {terms: ['dune', 'The Matrix']}],
    ['watchlist', CODECS.watchlist as Codec<never>, {rev: 3, state: {entries: {'movie:603': {addedAt: 5, snapshot: matrix}, 'tv:944947': {addedAt: 4, snapshot: legacy}}, removed: {'tv:1399': 9}}}],
    ['diary', CODECS.diary as Codec<never>, {rev: 1, state: {clearedAt: 0, entries: {d_1: {
      id: 'd_1', key: 'movie:603', snapshot: matrix, watchedOn: '2026-11-20', rating: 9, note: 'Again', rewatch: true,
      createdAt: 10, updatedAt: 11, deletedAt: 0,
    }, w1_8462: {
      id: 'w1_8462', key: 'movie:8462', snapshot: legacy, watchedOn: null, rating: null, note: '', rewatch: false,
      createdAt: 5, updatedAt: 5, deletedAt: 0,
    }}}}],
    ['lists', CODECS.lists as Codec<never>, {rev: 2, state: {clearedAt: 1, lists: {l_1: {
      id: 'l_1', name: 'Weekend', createdAt: 1, updatedAt: 2, removedAt: 0,
      items: {'movie:603': {at: 3, value: true, snapshot: matrix}, 'tv:1399': {at: 4, value: false, snapshot: legacy}},
    }}}}],
    ['recent', CODECS.recent as Codec<never>, {rev: 4, state: {entries: {'movie:603': {viewedAt: 8, snapshot: matrix}}, removed: {'tv:1399': 7}, clearedAt: 2}}],
    ['libraryOwner', CODECS.libraryOwner as Codec<never>, {uid: 'uid123', settled: false}],
    ['syncState', CODECS.syncState as Codec<never>, {
      sections: {
        watchlist: {remoteUpdateTime: '2026-11-26T10:00:00.123456Z', syncedRev: 3},
        diary: {remoteUpdateTime: null, syncedRev: 0},
        lists: {remoteUpdateTime: null, syncedRev: 1},
        recent: {remoteUpdateTime: null, syncedRev: 0},
        preferences: {remoteUpdateTime: null, syncedRev: 2},
      },
      lastSyncedAt: 1764150000000,
      deleted: false,
      importPending: {attempts: 2, nextAttemptAt: 1764160000000},
      v1CheckedAt: null,
    }],
    ['stash', CODECS.stash as Codec<never>, {savedAt: 1, prefs, watchlist: {entries: {}, removed: {}}, recent: {entries: {}, removed: {}, clearedAt: 0}}],
    ['migration', CODECS.migration as Codec<never>, {localV1: 'done', completedAt: 100, v1CleanupAt: 300}],
    ['homeCache', CODECS.homeCache as Codec<never>, {savedAt: 5, data: {v: 2, generatedAt: '2026-11-26T10:00:00Z', hero: [], rails: []}}],
    ['referenceCache', CODECS.referenceCache as Codec<never>, {savedAt: 5, regions: [{code: 'IN', name: 'India'}]}],
    ['catalogEpoch', CODECS.catalogEpoch as Codec<never>, CATALOG_EPOCH],
    ['imageHost', CODECS.imageHost as Codec<never>, {mode: 'proxy', until: 1764150000000}],
    ['titleUi', CODECS.titleUi as Codec<never>, {signInHintShown: true}],
    ['libraryUi', CODECS.libraryUi as Codec<never>, {signInRowHidden: false}],
    ['alerts', CODECS.alerts as Codec<never>, {enabled: false}],
  ];
  assert.deepEqual(cases.map(([name]) => name).sort(), Object.keys(CODECS).sort());
  for (const [name, codec, value] of cases) assert.deepEqual(roundTrip(codec, value as never), value, name);
});

test('preferences decode field by field and an invalid field falls back to its default with stamp 0', () => {
  const decoded = decodeData(CODECS.prefs, {
    values: {
      theme: 'sepia', accent: 'rust', region: 'india', services: {IN: [8, 8, -1, 'x', 119], in: [1], US: 'all', GB: []}, recentPaused: 'yes', trailerCaptions: true,
      browseDefaults: {genre: 'anime', quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'},
      alerts: {dailyHour: 30, quality: '1080p', genre: 'Drama'},
    },
    stamps: {theme: 5, accent: 6, region: 7, services: 8, recentPaused: 9, trailerCaptions: -1, browseDefaults: 10, alerts: 11},
  });
  assert.deepEqual(decoded, {
    values: {
      theme: 'dark', accent: 'default', region: null, services: {IN: [8, 119]}, recentPaused: false, trailerCaptions: true,
      browseDefaults: {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'},
      alerts: {dailyPicks: true, dailyHour: 19, quality: '1080p', minimumRating: 0, genre: null, quietHours: false, quietStartHour: 22, quietEndHour: 8, perTitle: false},
    },
    stamps: {theme: 0, accent: 0, region: 0, services: 8, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 11},
  });
  assert.equal(decodeData(CODECS.prefs, {values: {alerts: 'on'}, stamps: {alerts: 4}})?.stamps.alerts, 0);
  const browse = decodeData(CODECS.prefs, {values: {browseDefaults: {genre: 'sci-fi', quality: '2160p', minimumRating: 7, sort: 'seeds', order: 'asc'}}, stamps: {browseDefaults: 3}});
  assert.deepEqual([browse?.values.browseDefaults, browse?.stamps.browseDefaults], [{genre: 'sci-fi', quality: '2160p', minimumRating: 7, sort: 'seeds', order: 'asc'}, 3]);
  assert.deepEqual(decodeData(CODECS.prefs, {}), decodeData(CODECS.prefs, {values: null, stamps: []}));
  assert.equal(decodeData(CODECS.prefs, 'dark'), null);
  const tooMany = Object.fromEntries(Array.from({length: 251}, (_, index) => [`${String.fromCharCode(65 + Math.floor(index / 26))}${String.fromCharCode(65 + (index % 26))}`, [1]]));
  assert.deepEqual(decodeData(CODECS.prefs, {values: {services: tooMany}, stamps: {services: 4}})?.values.services, {});
  const capped = decodeData(CODECS.prefs, {values: {services: {IN: Array.from({length: 70}, (_, index) => index + 1)}}, stamps: {services: 4}});
  assert.equal(capped?.values.services.IN?.length, 64);
  assert.equal(capped?.stamps.services, 4);
});

test('consent, detected region, owner, image host and UI flags reject invalid records whole', () => {
  const consent = {analytics: false, youtube: true, noticeVersion: '', decidedAt: null};
  assert.deepEqual(decodeData(CODECS.consent, consent), consent);
  for (const invalid of [{...consent, analytics: 'no'}, {...consent, decidedAt: '2026-11-26'}, {...consent, decidedAt: 1}, {...consent, noticeVersion: 3}, null]) {
    assert.equal(decodeData(CODECS.consent, invalid), null, JSON.stringify(invalid));
  }
  assert.equal(decodeData(CODECS.detectedRegion, {code: 'IN', source: 'gps', at: 1}), null);
  assert.equal(decodeData(CODECS.detectedRegion, {code: 'in', source: 'geo', at: 1}), null);
  assert.equal(decodeData(CODECS.detectedRegion, {code: 'IN', source: 'geo', at: -1}), null);
  assert.equal(decodeData(CODECS.libraryOwner, {uid: '', settled: true}), null);
  assert.deepEqual(decodeData(CODECS.libraryOwner, {uid: null, settled: true}), {uid: null, settled: true});
  assert.equal(decodeData(CODECS.imageHost, {mode: 'cdn', until: 1}), null);
  assert.equal(decodeData(CODECS.imageHost, {mode: 'direct', until: 1.5}), null);
  assert.equal(decodeData(CODECS.catalogEpoch, -1), null);
  assert.equal(decodeData(CODECS.catalogEpoch, '2'), null);
  assert.equal(decodeData(CODECS.titleUi, {signInHintShown: 1}), null);
  assert.equal(decodeData(CODECS.libraryUi, {}), null);
  for (const invalid of [{}, {confirmedAt: '2026-12-23'}, {confirmedAt: 1766482200000}, {confirmedAt: null}, null, true]) {
    assert.equal(decodeData(CODECS.welcome, invalid), null, JSON.stringify(invalid));
  }
  assert.equal(decodeData(CODECS.alerts, {enabled: 'false'}), null);
  assert.equal(decodeData(CODECS.alerts, null), null);
});

test('recent searches keep the newest ten distinct terms, ignoring case', () => {
  const terms = ['Dune', 'dune', 'Matrix', '', '   ', 7, 'matrix', ...Array.from({length: 12}, (_, index) => `term ${index}`)];
  const decoded = decodeData(CODECS.recentSearches, {terms});
  assert.deepEqual(decoded?.terms, ['Dune', 'Matrix', 'term 0', 'term 1', 'term 2', 'term 3', 'term 4', 'term 5', 'term 6', 'term 7']);
  assert.equal(decodeData(CODECS.recentSearches, {terms: 'dune'}), null);
});

test('library sections drop invalid records and keep the valid ones', () => {
  const watchlist = decodeData(CODECS.watchlist, {rev: 2, state: {
    entries: {
      'movie:603': {addedAt: 5, snapshot: matrix, extra: true},
      'movie:0': {addedAt: 5, snapshot: matrix},
      'person:1': {addedAt: 5, snapshot: matrix},
      'tv:1399': {addedAt: -1, snapshot: matrix},
      'tv:1400': {addedAt: 1, snapshot: {title: 'Untitled', year: '1999', posterPath: 3, slug: null, extra: 'dropped'}},
      'tv:1401': {addedAt: 1, snapshot: {...matrix, title: null}},
      'tv:944947': {addedAt: 1},
    },
    removed: {'movie:604': 4, 'movie:605': 'yesterday'},
  }});
  assert.deepEqual(watchlist, {rev: 2, state: {
    entries: {
      'movie:603': {addedAt: 5, snapshot: matrix},
      'tv:1400': {addedAt: 1, snapshot: {title: 'Untitled', year: null, posterPath: null, slug: ''}},
    },
    removed: {'movie:604': 4},
  }});
  const entry = {id: 'd_1', key: 'movie:603', snapshot: matrix, watchedOn: '2026-02-28', rating: 9, note: '', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0};
  const diary = decodeData(CODECS.diary, {rev: 1, state: {clearedAt: 'never', entries: {
    d_1: entry,
    d_2: {...entry, id: 'd_2', watchedOn: '2026-11-31'},
    d_3: {...entry, id: 'd_3', rating: 11},
    d_4: {...entry, id: 'd_x'},
    d_5: {...entry, id: 'd_5', key: 'person:1'},
    'bad id': {...entry, id: 'bad id'},
    d_6: {...entry, id: 'd_6', watchedOn: '2026-11-20', rating: 1, note: 'Fine'},
  }}});
  assert.deepEqual(Object.keys(diary?.state.entries ?? {}), ['d_1', 'd_6']);
  assert.equal(diary?.state.clearedAt, 0);
  const lists = decodeData(CODECS.lists, {rev: 1, state: {clearedAt: 0, lists: {
    l_1: {id: 'l_1', name: 'Keep', createdAt: 1, updatedAt: 1, removedAt: 0, items: {'movie:603': {at: 1, value: true, snapshot: matrix}, 'v2:1': {at: 1, value: true, snapshot: matrix}, 'tv:1': {at: 1, value: 'yes', snapshot: matrix}}},
    l_2: {id: 'l_2', name: 3, createdAt: 1, updatedAt: 1, removedAt: 0, items: {}},
    l_3: {id: 'l_3', name: 'No items', createdAt: 1, updatedAt: 1, removedAt: 2},
  }}});
  assert.deepEqual(lists?.state.lists, {
    l_1: {id: 'l_1', name: 'Keep', createdAt: 1, updatedAt: 1, removedAt: 0, items: {'movie:603': {at: 1, value: true, snapshot: matrix}}},
    l_3: {id: 'l_3', name: 'No items', createdAt: 1, updatedAt: 1, removedAt: 2, items: {}},
  });
  assert.deepEqual(decodeData(CODECS.recent, {rev: 0, state: {entries: {'movie:603': {viewedAt: 'now', snapshot: matrix}}}}), {
    rev: 0, state: {entries: {}, removed: {}, clearedAt: 0},
  });
});

test('stored snapshots from before the facts read unchanged, and stored facts read back when valid', () => {
  const withFacts: TitleSnapshot = {...matrix, backdropPath: 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/background.jpg', rating: 8.7, genres: ['Action', 'Sci-Fi']};
  const stored = (snapshot: unknown) => decodeData(CODECS.watchlist, {rev: 1, state: {entries: {'movie:603': {addedAt: 5, snapshot}}, removed: {}}})?.state.entries['movie:603']?.snapshot;
  assert.deepEqual(stored(matrix), matrix);
  assert.deepEqual(Object.keys(stored(matrix) ?? {}).sort(), ['posterPath', 'slug', 'title', 'year']);
  assert.deepEqual(stored(withFacts), withFacts);
  assert.deepEqual(stored({...matrix, backdropPath: 'javascript:alert(1)', rating: 42, genres: ['<script>']}), matrix);
  assert.deepEqual(roundTrip(CODECS.recent, {rev: 2, state: {entries: {'movie:603': {viewedAt: 8, snapshot: withFacts}}, removed: {}, clearedAt: 0}}), {
    rev: 2, state: {entries: {'movie:603': {viewedAt: 8, snapshot: withFacts}}, removed: {}, clearedAt: 0},
  });
  const entry = {id: 'd_1', key: 'movie:603', snapshot: withFacts, watchedOn: '2026-02-28', rating: 9, note: '', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0};
  assert.deepEqual(decodeData(CODECS.diary, {rev: 1, state: {clearedAt: 0, entries: {d_1: entry}}})?.state.entries.d_1.snapshot, withFacts);
  const lists = decodeData(CODECS.lists, {rev: 1, state: {clearedAt: 0, lists: {
    l_1: {id: 'l_1', name: 'Keep', createdAt: 1, updatedAt: 1, removedAt: 0, items: {'movie:603': {at: 1, value: true, snapshot: withFacts}}},
  }}});
  assert.deepEqual(lists?.state.lists.l_1.items['movie:603']?.snapshot, withFacts);
});

test('stored library sections reject entries, items and tombstones keyed by a v1 id or an IMDb code', () => {
  const old = ['v1:8462', 'imdb:tt0133093'];
  const keyed = <T>(value: T): Record<string, T> => Object.fromEntries([...old, 'movie:603'].map((key) => [key, value]));
  assert.deepEqual(decodeData(CODECS.watchlist, {rev: 1, state: {entries: keyed({addedAt: 5, snapshot: matrix}), removed: keyed(4)}}), {
    rev: 1, state: {entries: {'movie:603': {addedAt: 5, snapshot: matrix}}, removed: {'movie:603': 4}},
  });
  const entry = {snapshot: matrix, watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0};
  const diary = decodeData(CODECS.diary, {rev: 1, state: {clearedAt: 0, entries: {
    d_1: {...entry, id: 'd_1', key: 'v1:8462'},
    d_2: {...entry, id: 'd_2', key: 'imdb:tt0133093', deletedAt: 2},
    d_3: {...entry, id: 'd_3', key: 'movie:603'},
  }}});
  assert.deepEqual(Object.keys(diary?.state.entries ?? {}), ['d_3']);
  const lists = decodeData(CODECS.lists, {rev: 1, state: {clearedAt: 0, lists: {
    l_1: {id: 'l_1', name: 'Keep', createdAt: 1, updatedAt: 1, removedAt: 0, items: keyed({at: 1, value: true, snapshot: matrix})},
  }}});
  assert.deepEqual(Object.keys(lists?.state.lists.l_1.items ?? {}), ['movie:603']);
  const recent = decodeData(CODECS.recent, {rev: 1, state: {entries: keyed({viewedAt: 3, snapshot: matrix}), removed: keyed(2), clearedAt: 0}});
  assert.deepEqual(recent, {rev: 1, state: {entries: {'movie:603': {viewedAt: 3, snapshot: matrix}}, removed: {'movie:603': 2}, clearedAt: 0}});
});

test('a __proto__ record id is dropped instead of replacing the prototype', () => {
  const entry = {id: '__proto__', key: 'movie:603', snapshot: matrix, watchedOn: null, rating: null, note: '', rewatch: false, createdAt: 1, updatedAt: 1, deletedAt: 0};
  const list = {id: '__proto__', name: 'Sneaky', createdAt: 1, updatedAt: 1, removedAt: 0, items: {}};
  const store = memoryStore({
    [KEYS.diary]: `{"v":1,"d":{"rev":1,"state":{"clearedAt":0,"entries":{"__proto__":${JSON.stringify(entry)}}}}}`,
    [KEYS.lists]: `{"v":1,"d":{"rev":1,"state":{"clearedAt":0,"lists":{"__proto__":${JSON.stringify(list)}}}}}`,
  });
  const diary = readValue(store, KEYS.diary, CODECS.diary);
  const lists = readValue(store, KEYS.lists, CODECS.lists);
  assert.deepEqual(diary, {rev: 1, state: {clearedAt: 0, entries: {}}});
  assert.deepEqual(lists, {rev: 1, state: {clearedAt: 0, lists: {}}});
  assert.equal(Object.getPrototypeOf(diary?.state.entries), Object.prototype);
  assert.equal(Object.getPrototypeOf(lists?.state.lists), Object.prototype);
});

test('section envelopes need an integer revision and a state object', () => {
  for (const data of [{state: {entries: {}, removed: {}}}, {rev: -1, state: {}}, {rev: 1.5, state: {}}, {rev: 1, state: []}, {rev: 1}, []]) {
    assert.equal(decodeData(CODECS.watchlist, data), null, JSON.stringify(data));
  }
});

test('sync records fill missing sections and drop malformed bookkeeping', () => {
  assert.deepEqual(decodeData(CODECS.syncState, {sections: {diary: {remoteUpdateTime: 5, syncedRev: 4}}, lastSyncedAt: 'today', deleted: 'yes', importPending: {attempts: 1}}), {
    sections: {
      watchlist: {remoteUpdateTime: null, syncedRev: 0},
      diary: {remoteUpdateTime: null, syncedRev: 4},
      lists: {remoteUpdateTime: null, syncedRev: 0},
      recent: {remoteUpdateTime: null, syncedRev: 0},
      preferences: {remoteUpdateTime: null, syncedRev: 0},
    },
    lastSyncedAt: null,
    deleted: false,
    importPending: null,
    v1CheckedAt: null,
  });
  assert.equal(decodeData(CODECS.syncState, 'synced'), null);
});

test('stashes keep their valid sections and need a save time', () => {
  assert.deepEqual(decodeData(CODECS.stash, {savedAt: 9, prefs: 'light', diary: {clearedAt: 0, entries: {}}, lists: null}), {
    savedAt: 9,
    diary: {clearedAt: 0, entries: {}},
  });
  assert.equal(decodeData(CODECS.stash, {diary: {clearedAt: 0, entries: {}}}), null);
});

test('migration records validate the phase and drop fields they no longer carry', () => {
  const decoded = decodeData(CODECS.migration, {
    localV1: 'pending',
    completedAt: 'soon',
    resolutions: {'v1:3': {unresolved: true, attempts: 1, nextAttemptAt: 2, final: true}},
    v1CleanupAt: 300,
    noticeShown: true,
  });
  assert.deepEqual(decoded, {localV1: 'pending', completedAt: null, v1CleanupAt: 300});
  assert.equal(decodeData(CODECS.migration, {localV1: 'running'}), null);
});

test('home caches keep a v2 home response and reject anything else whole', () => {
  const data = {v: 2, generatedAt: '2026-11-26T10:00:00Z', hero: [], rails: []};
  assert.deepEqual(decodeData(CODECS.homeCache, {savedAt: 5, data}), {savedAt: 5, data});
  assert.equal(decodeData(CODECS.homeCache, {savedAt: 5, data: {...data, v: 1}}), null);
  assert.equal(decodeData(CODECS.homeCache, {savedAt: 5, data: {...data, generatedAt: 5}}), null);
  assert.equal(decodeData(CODECS.homeCache, {savedAt: 5, data: {...data, rails: null}}), null);
  assert.equal(decodeData(CODECS.homeCache, {data}), null);
});

test('reference caches drop malformed regions', () => {
  assert.deepEqual(decodeData(CODECS.referenceCache, {
    savedAt: 1,
    genres: [{id: 28, name: 'Action', types: ['movie']}],
    regions: [{code: 'IN', name: 'India'}, {code: 'IND', name: 'India'}, 'US'],
  }), {savedAt: 1, regions: [{code: 'IN', name: 'India'}]});
  assert.equal(decodeData(CODECS.referenceCache, {savedAt: 1, genres: []}), null);
});
