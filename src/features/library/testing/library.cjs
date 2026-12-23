const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {spy} = require('../../../../tests/helpers/rnMock.cjs');

function memoryKv(options = {}) {
  const data = new Map(Object.entries(options.initial ?? {}));
  const writes = [];
  const store = {
    data,
    writes,
    failWrites: options.failWrites ?? (() => false),
    getString: (key) => (data.has(key) ? data.get(key) : undefined),
    setString: (key, value) => {
      writes.push(key);
      if (store.failWrites(key, writes.length)) return false;
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
  store.module = {
    default: {
      getItemSync: (key) => (data.has(key) ? data.get(key) : null),
      setItemSync: (key, value) => {
        if (!store.setString(key, value)) throw new Error('disk full');
      },
      removeItemSync: (key) => {
        data.delete(key);
      },
      getAllKeysSync: () => [...data.keys()],
    },
  };
  return store;
}

const FIXED_NOW = 1_800_000_000_000;

function fixedClock(start = FIXED_NOW) {
  let counter = 0;
  const clock = {now: () => clock.time, random: () => 0.5, time: start};
  return {
    clock,
    randomSuffix: () => 'abcdefghij',
    newRecordId: (prefix, stamp) => {
      counter += 1;
      return `${prefix}_${stamp.toString(36)}_${String(counter).padStart(10, '0')}`;
    },
  };
}

function libraryMocks({kv = memoryKv(), clock = fixedClock(), preferences = {recentPaused: false}, extra = {}} = {}) {
  const showSnackbar = spy();
  const track = spy();
  const mocks = {
    '@/core/storage/kv': {kv},
    'expo-sqlite/kv-store': kv.module,
    '@/core/ui/components/SnackbarHost': {showSnackbar},
    '@/core/platform/telemetry/events': {track},
    '@/features/settings/public/preferences': {getPreferences: () => preferences},
    './clock': clock,
    '../stores/clock': clock,
    ...extra,
  };
  return {kv, clock, showSnackbar, track, preferences, mocks, load: (file, more = {}) => loadTs(file, {...mocks, ...more})};
}

function snapshot(title, year = 2020) {
  return {title, year, posterPath: null, slug: ''};
}

module.exports = {FIXED_NOW, fixedClock, libraryMocks, memoryKv, snapshot, spy};
