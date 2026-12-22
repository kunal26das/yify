import {NO_RESOLUTIONS} from '@/core/domain/legacy/rekey';
import type {DiaryState, ListsState, RecentState, WatchlistState} from '@/core/domain/library';
import type {PreferencesSectionState} from '@/core/domain/preferences';
import * as diary from '@/core/domain/sync/diary';
import * as lists from '@/core/domain/sync/lists';
import {V1_IMPORT_VERSION} from '@/core/domain/sync/meta';
import * as preferences from '@/core/domain/sync/preferences';
import * as recent from '@/core/domain/sync/recent';
import * as watchlist from '@/core/domain/sync/watchlist';
import {createFirestoreRest} from '@/core/platform/firestore/rest';
import type {ImportOutcome, ImportRequest, SectionAdapter, SyncEngine} from '../engine';
import {createSyncEngine, sectionHandle} from '../engine';
import type {ImportAdapters} from '../importV1';
import type {FakeFirestore, FakeTimers, MemoryAccess} from './fakes';
import {fakeTimers, memoryAccess, memoryKv} from './fakes';

export const START = Date.UTC(2026, 11, 1, 12);

export interface Device {
  engine: SyncEngine;
  kv: ReturnType<typeof memoryKv>;
  timers: FakeTimers;
  tokens: boolean[];
  imports: ImportRequest[];
  watchlist: MemoryAccess<WatchlistState>;
  diary: MemoryAccess<DiaryState>;
  lists: MemoryAccess<ListsState>;
  recent: MemoryAccess<RecentState>;
  preferences: MemoryAccess<PreferencesSectionState>;
}

export interface DeviceOptions {
  token?: (force: boolean) => Promise<string | null>;
  importV1?: (request: ImportRequest, adapters: ImportAdapters, rest: ReturnType<typeof createFirestoreRest>) => Promise<ImportOutcome>;
  clockOffset?: number;
  kv?: ReturnType<typeof memoryKv>;
  online?: () => boolean;
}

function codecAdapter<S>(name: SectionAdapter<S>['name'], budgetBytes: number, codec: {
  empty(): S; encode(state: S): string; decode(payload: string): S | null; merge(a: S, b: S): S; clamp(state: S, ceiling: number): S;
}, access: MemoryAccess<S>, normalize: (state: S) => S): SectionAdapter<S> {
  return {
    name,
    budgetBytes,
    read: () => access.read(),
    apply: (state, options) => access.apply(state, options),
    subscribe: (listener) => access.subscribe(listener),
    reset: () => access.reset(),
    encode: codec.encode,
    decode: codec.decode,
    merge: codec.merge,
    clamp: codec.clamp,
    normalize,
    empty: codec.empty,
  };
}

export function metaImport(request: ImportRequest): Promise<ImportOutcome> {
  return Promise.resolve({kind: 'imported', meta: {state: {v1Import: {at: request.now, version: V1_IMPORT_VERSION, usersUpdateTime: null, journalUpdateTime: null}}, updateTime: '2026-12-01T12:00:00.000001Z'}});
}

export function device(fake: FakeFirestore, options: DeviceOptions = {}): Device {
  const timers = fakeTimers(START + (options.clockOffset ?? 0));
  const kv = options.kv ?? memoryKv();
  const tokens: boolean[] = [];
  const imports: ImportRequest[] = [];
  const access = {
    watchlist: memoryAccess(watchlist.empty),
    diary: memoryAccess(diary.empty),
    lists: memoryAccess(lists.empty),
    recent: memoryAccess(recent.empty),
    preferences: memoryAccess(preferences.empty),
  };
  const rest = createFirestoreRest({projectId: 'demo-yify', fetch: fake.fetch, baseUrl: 'https://firestore.test'});
  const adapters: ImportAdapters = {
    watchlist: codecAdapter('watchlist', watchlist.WATCHLIST_BUDGET_BYTES, watchlist, access.watchlist, (state) => watchlist.normalize(state, NO_RESOLUTIONS)),
    diary: codecAdapter('diary', diary.DIARY_BUDGET_BYTES, diary, access.diary, (state) => diary.normalize(state, NO_RESOLUTIONS)),
    lists: codecAdapter('lists', lists.LISTS_BUDGET_BYTES, lists, access.lists, (state) => lists.normalize(state, NO_RESOLUTIONS)),
    recent: codecAdapter('recent', recent.RECENT_BUDGET_BYTES, recent, access.recent, (state) => recent.normalize(state, NO_RESOLUTIONS)),
    preferences: codecAdapter('preferences', preferences.PREFERENCES_BUDGET_BYTES, preferences, access.preferences, preferences.normalize),
  };
  const engine = createSyncEngine({
    sections: [
      sectionHandle(adapters.watchlist),
      sectionHandle(adapters.diary),
      sectionHandle(adapters.lists),
      sectionHandle(adapters.recent),
      sectionHandle(adapters.preferences),
    ],
    rest,
    kv,
    getToken: (force) => {
      tokens.push(force);
      return options.token ? options.token(force) : Promise.resolve('token-1');
    },
    importV1: (request) => {
      imports.push(request);
      return options.importV1 ? options.importV1(request, adapters, rest) : metaImport(request);
    },
    now: () => timers.now(),
    random: () => 0.5,
    setTimer: (callback, ms) => timers.setTimer(callback, ms),
    clearTimer: (handle) => timers.clearTimer(handle),
    isOnline: options.online ?? (() => true),
  });
  return {engine, kv, timers, tokens, imports, ...access};
}

