import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import type {LoadedModule, Mocks} from '../../../../tests/helpers/loadTs.mts';
import {spy} from '../../../../tests/helpers/rnMock.mts';

export {spy};

export interface MemoryKvOptions {
  initial?: Record<string, string>;
  failWrites?: (key: string, writes: number) => boolean;
}

export function memoryKv(options: MemoryKvOptions = {}) {
  const data = new Map(Object.entries(options.initial ?? {}));
  const writes: string[] = [];
  const store = {
    data,
    writes,
    failWrites: options.failWrites ?? (() => false),
    getString: (key: string) => (data.has(key) ? data.get(key) : undefined),
    setString: (key: string, value: string) => {
      writes.push(key);
      if (store.failWrites(key, writes.length)) return false;
      data.set(key, value);
      return true;
    },
    remove: (key: string) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
    module: {
      default: {
        getItemSync: (key: string) => (data.has(key) ? data.get(key) : null),
        setItemSync: (key: string, value: string) => {
          if (!store.setString(key, value)) throw new Error('disk full');
        },
        removeItemSync: (key: string) => {
          data.delete(key);
        },
        getAllKeysSync: () => [...data.keys()],
      },
    },
  };
  return store;
}

export type MemoryKv = ReturnType<typeof memoryKv>;

export const FIXED_NOW = 1_800_000_000_000;

export interface FixedClock {
  now: () => number;
  random: () => number;
  time: number;
}

export function fixedClock(start = FIXED_NOW) {
  let counter = 0;
  const clock: FixedClock = {now: () => clock.time, random: () => 0.5, time: start};
  return {
    clock,
    randomSuffix: () => 'abcdefghij',
    newRecordId: (prefix: string, stamp: number) => {
      counter += 1;
      return `${prefix}_${stamp.toString(36)}_${String(counter).padStart(10, '0')}`;
    },
  };
}

export type FixedClocks = ReturnType<typeof fixedClock>;

export interface LibraryMocksOptions {
  kv?: MemoryKv;
  clock?: FixedClocks;
  preferences?: Record<string, unknown>;
  extra?: Mocks;
}

export function libraryMocks({kv = memoryKv(), clock = fixedClock(), preferences = {recentPaused: false}, extra = {}}: LibraryMocksOptions = {}) {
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
  return {kv, clock, showSnackbar, track, preferences, mocks, load: <Module = LoadedModule,>(file: string, more: Mocks = {}) => loadTs<Module>(file, {...mocks, ...more})};
}

export function snapshot(title: string, year: number | null = 2020) {
  return {title, year, posterPath: null, slug: ''};
}
