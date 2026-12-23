import type {Preferences, PreferenceStamps, PreferencesSectionState} from '@/core/domain/preferences';
import {DEFAULT_PREFERENCES} from '@/core/domain/preferences';
import type {SyncedStoreAccess} from '@/core/domain/sync/types';
import type {Codec} from '@/core/storage/json';
import {readValue, writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface PreferencesRecord {
  rev: number;
  state: PreferencesSectionState;
}

export type PreferenceChange = <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;

export interface PreferencesStoreOptions {
  kv: KeyValueStore;
  now?: () => number;
  onChange?: PreferenceChange;
}

export interface PreferencesStore {
  store: Store<PreferencesRecord>;
  get(): Preferences;
  set<K extends keyof Preferences>(key: K, value: Preferences[K]): boolean;
  access: SyncedStoreAccess<PreferencesSectionState>;
}

export const PREFERENCE_KEYS: readonly (keyof Preferences)[] = ['theme', 'accent', 'region', 'services', 'recentPaused', 'trailerCaptions', 'browseDefaults', 'alerts'];

export function zeroStamps(): PreferenceStamps {
  return {theme: 0, accent: 0, region: 0, services: 0, recentPaused: 0, trailerCaptions: 0, browseDefaults: 0, alerts: 0};
}

export function defaultPreferencesRecord(): PreferencesRecord {
  return {rev: 0, state: {values: {...DEFAULT_PREFERENCES, services: {}}, stamps: zeroStamps()}};
}

export const SERVER_PREFERENCES: PreferencesRecord = defaultPreferencesRecord();

export function nextStamp(now: number, latest: number): number {
  return Math.max(Math.trunc(now), latest + 1);
}

export function latestStamp(stamps: PreferenceStamps): number {
  return Math.max(0, ...PREFERENCE_KEYS.map((key) => stamps[key]));
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function samePreference(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || canonical(a) === canonical(b);
}

function storedRev(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const rev = (data as {rev?: unknown}).rev;
  return typeof rev === 'number' && Number.isSafeInteger(rev) && rev >= 0 ? rev : null;
}

export const PREFERENCES_RECORD_CODEC: Codec<PreferencesRecord> = {
  version: CODECS.prefs.version,
  decode(data) {
    const state = CODECS.prefs.decode(data);
    if (state === null) return null;
    return {rev: storedRev(data) ?? (latestStamp(state.stamps) > 0 ? 1 : 0), state};
  },
  encode(record) {
    return {...(CODECS.prefs.encode(record.state) as object), rev: record.rev};
  },
};

function sanitize(state: PreferencesSectionState): PreferencesSectionState | null {
  return CODECS.prefs.decode(state);
}

export function sameSectionState(a: PreferencesSectionState, b: PreferencesSectionState): boolean {
  return samePreference(a.values, b.values) && samePreference(a.stamps, b.stamps);
}

export function createPreferencesStore(options: PreferencesStoreOptions): PreferencesStore {
  const now = options.now ?? (() => Date.now());
  const store = createStore<PreferencesRecord>({
    load: () => readValue(options.kv, KEYS.prefs, PREFERENCES_RECORD_CODEC) ?? defaultPreferencesRecord(),
    save: (record) => {
      writeValue(options.kv, KEYS.prefs, PREFERENCES_RECORD_CODEC, record);
    },
    serverState: SERVER_PREFERENCES,
  });

  return {
    store,
    get: () => store.get().state.values,
    set(key, value) {
      let accepted = false;
      store.set((record) => {
        if (samePreference(record.state.values[key], value)) return record;
        const stamps = {...record.state.stamps, [key]: nextStamp(now(), latestStamp(record.state.stamps))};
        const candidate = sanitize({values: {...record.state.values, [key]: value}, stamps});
        if (candidate === null || !samePreference(candidate.values[key], value)) return record;
        accepted = true;
        return {rev: record.rev + 1, state: candidate};
      });
      if (accepted) options.onChange?.(key, value);
      return accepted;
    },
    access: {
      read: () => store.get(),
      apply(state, {dirty}) {
        const next = sanitize(state);
        if (next === null) return;
        store.set((record) => {
          if (!dirty && sameSectionState(record.state, next)) return record;
          return {rev: dirty ? record.rev + 1 : record.rev, state: next};
        });
      },
      subscribe: (listener) => store.subscribe(listener),
      reset() {
        store.set((record) => {
          const empty = defaultPreferencesRecord();
          if (sameSectionState(record.state, empty.state)) return record;
          return {rev: record.rev + 1, state: empty.state};
        });
      },
    },
  };
}
