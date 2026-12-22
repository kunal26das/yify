import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyCatalogEpoch} from './catalogEpoch';
import type {KeyValueStore} from './kv';
import {CATALOG_EPOCH, KEYS} from './keys';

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

const BEFORE_SWITCH = {
  [KEYS.prefs]: '{"v":1,"d":{"values":{"theme":"dark"},"stamps":{"theme":4}}}',
  [KEYS.consent]: '{"v":1,"d":{"analytics":true,"youtube":true,"noticeVersion":"v1","decidedAt":null}}',
  [KEYS.recentSearches]: '{"v":1,"d":{"terms":["dune"]}}',
  [KEYS.watchlist]: '{"v":1,"d":{"rev":3,"state":{"entries":{"movie:603":{"addedAt":5}},"removed":{}}}}',
  [KEYS.diary]: '{"v":1,"d":{"rev":1,"state":{"clearedAt":0,"entries":{}}}}',
  [KEYS.lists]: '{"v":1,"d":{"rev":1,"state":{"clearedAt":0,"lists":{}}}}',
  [KEYS.recent]: '{"v":1,"d":{"rev":1,"state":{"entries":{},"removed":{},"clearedAt":0}}}',
  [KEYS.libraryOwner]: '{"v":1,"d":{"uid":"uid123","settled":true}}',
  [KEYS.syncState('uid123')]: '{"v":1,"d":{}}',
  [KEYS.stash('uid123')]: '{"v":1,"d":{"savedAt":1}}',
  [KEYS.migration]: '{"v":1,"d":{"localV1":"done","completedAt":1,"resolutions":{},"v1CleanupAt":null,"noticeShown":true}}',
  [KEYS.homeCache]: '{"v":1,"d":{"savedAt":1,"data":{}}}',
  'v2.cache.home.IN': '{"v":1,"d":{"savedAt":1,"data":{}}}',
  [KEYS.referenceCache]: '{"v":1,"d":{"savedAt":1,"regions":[]}}',
  [KEYS.imageHost]: '{"v":1,"d":{"mode":"direct","until":1}}',
  'settings:theme': 'dark',
  'watchlist:items': '[]',
};

test('the first launch after the catalog switch clears catalog-keyed state once and keeps settings and v1 data', () => {
  const store = memoryStore(BEFORE_SWITCH);
  assert.equal(applyCatalogEpoch(store), true);
  assert.deepEqual([...store.data.keys()].sort(), [
    KEYS.catalogEpoch,
    KEYS.consent,
    KEYS.imageHost,
    KEYS.prefs,
    KEYS.recentSearches,
    'settings:theme',
    'watchlist:items',
  ].sort());
  assert.equal(store.data.get(KEYS.catalogEpoch), JSON.stringify({v: 1, d: CATALOG_EPOCH}));
  assert.equal(store.data.get(KEYS.prefs), BEFORE_SWITCH[KEYS.prefs]);
  store.data.set(KEYS.watchlist, '{"v":1,"d":{"rev":1,"state":{"entries":{},"removed":{}}}}');
  store.data.set(KEYS.migration, '{"v":1,"d":{"localV1":"done"}}');
  assert.equal(applyCatalogEpoch(store), false);
  assert.ok(store.data.has(KEYS.watchlist));
  assert.ok(store.data.has(KEYS.migration));
});

test('an older epoch clears again, while the current or a newer epoch leaves everything alone', () => {
  const older = memoryStore({...BEFORE_SWITCH, [KEYS.catalogEpoch]: JSON.stringify({v: 1, d: CATALOG_EPOCH - 1})});
  assert.equal(applyCatalogEpoch(older), true);
  assert.equal(older.data.has(KEYS.watchlist), false);
  for (const epoch of [CATALOG_EPOCH, CATALOG_EPOCH + 1]) {
    const store = memoryStore({...BEFORE_SWITCH, [KEYS.catalogEpoch]: JSON.stringify({v: 1, d: epoch})});
    assert.equal(applyCatalogEpoch(store), false);
    assert.equal(store.data.size, Object.keys(BEFORE_SWITCH).length + 1);
  }
  const corrupt = memoryStore({...BEFORE_SWITCH, [KEYS.catalogEpoch]: 'not json'});
  assert.equal(applyCatalogEpoch(corrupt), true);
  assert.equal(corrupt.data.has(KEYS.diary), false);
});
