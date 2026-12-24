import type {LegacySources} from '@/core/domain/legacy/convert';
import type {V1History, V1Journal} from '@/core/domain/legacy/v1Formats';
import {parseHistory, parseJournal, parseWatchlistItems} from '@/core/domain/legacy/v1Formats';
import type {PreferencesSectionState} from '@/core/domain/preferences';
import * as diary from '@/core/domain/sync/diary';
import * as lists from '@/core/domain/sync/lists';
import * as preferences from '@/core/domain/sync/preferences';
import * as recent from '@/core/domain/sync/recent';
import type {SectionName, SyncedStoreAccess} from '@/core/domain/sync/types';
import * as watchlist from '@/core/domain/sync/watchlist';
import {kv} from '@/core/storage/kv';
import {readV1Snapshot} from '@/core/storage/legacyV1';
import type {LibrarySectionAccess} from '@/features/library/public/syncAccess';
import {diarySyncAccess, listsSyncAccess, recentSyncAccess, watchlistSyncAccess} from '@/features/library/public/syncAccess';
import {preferencesSyncAccess} from '@/features/settings/public/preferences';
import type {SectionAdapter} from './engine';
import type {ImportAdapters} from './importV1';

interface Codec<S> {
  empty(): S;
  encode(state: S): string;
  same(a: S, b: S): boolean;
  decode(payload: string): S | null;
  merge(local: S, remote: S): S;
  clamp(state: S, ceiling: number): S;
}

function adapter<S>(name: SectionName, budgetBytes: number, codec: Codec<S>, access: SyncedStoreAccess<S>, normalize: (state: S) => S): SectionAdapter<S> {
  return {
    name,
    budgetBytes,
    read: () => access.read(),
    apply: (state, options) => access.apply(state, options),
    subscribe: (listener) => access.subscribe(listener),
    reset: () => access.reset(),
    encode: (state) => codec.encode(state),
    same: (a, b) => codec.same(a, b),
    decode: (payload) => codec.decode(payload),
    merge: (local, remote) => codec.merge(local, remote),
    clamp: (state, ceiling) => codec.clamp(state, ceiling),
    normalize,
    empty: () => codec.empty(),
  };
}

function library<S>(name: SectionName, budgetBytes: number, codec: Codec<S>, section: LibrarySectionAccess<S>): SectionAdapter<S> {
  return adapter(name, budgetBytes, codec, section.access, (state) => section.normalize(state));
}

export function createAdapters(): ImportAdapters {
  return {
    watchlist: library('watchlist', watchlist.WATCHLIST_BUDGET_BYTES, watchlist, watchlistSyncAccess),
    diary: library('diary', diary.DIARY_BUDGET_BYTES, diary, diarySyncAccess),
    lists: library('lists', lists.LISTS_BUDGET_BYTES, lists, listsSyncAccess),
    recent: library('recent', recent.RECENT_BUDGET_BYTES, recent, recentSyncAccess),
    preferences: adapter<PreferencesSectionState>('preferences', preferences.PREFERENCES_BUDGET_BYTES, preferences, preferencesSyncAccess, (state) => preferences.normalize(state)),
  };
}

export function localV1Sources(): LegacySources {
  const snapshot = readV1Snapshot(kv);
  const journals = snapshot.journals.map((record) => parseJournal(record.value)).filter((journal): journal is V1Journal => journal !== null);
  const history = parseHistory(snapshot.values.history);
  const histories: V1History[] = history === null ? [] : [history];
  return {watchlist: parseWatchlistItems(snapshot.values.watchlistItems) ?? [], journals, histories};
}
