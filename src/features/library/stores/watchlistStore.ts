import type {EntryKey} from '@/core/domain/keys';
import type {LibraryEntry, TitleSnapshot, WatchlistState} from '@/core/domain/library';
import {LIMITS} from '@/core/domain/library';
import {utf8Bytes} from '@/core/domain/sync/canonical';
import {cleanSnapshot, fillSnapshot} from '@/core/domain/sync/snapshot';
import {nextStamp} from '@/core/domain/sync/stamps';
import {empty, encode, latestStamp, liveCount, liveEntries, prune, WATCHLIST_BUDGET_BYTES} from '@/core/domain/sync/watchlist';
import {CODECS, KEYS} from '@/core/storage/keys';
import {clock} from './clock';
import {createSectionStore, keepsBudget, memoizeByState} from './sectionStore';

export type AddResult = 'added' | 'present' | 'full';

export const watchlistStore = createSectionStore<WatchlistState>({key: KEYS.watchlist, codec: CODECS.watchlist, empty});

export const liveWatchlist = memoizeByState((state: WatchlistState): readonly LibraryEntry[] => liveEntries(state));

export function watchlistHas(state: WatchlistState, key: EntryKey): boolean {
  return state.entries[key] !== undefined;
}

export function watchlistEntry(key: EntryKey): LibraryEntry | null {
  const entry = watchlistStore.state().entries[key];
  return entry === undefined ? null : {key, addedAt: entry.addedAt, snapshot: entry.snapshot};
}

function withEntry(state: WatchlistState, key: EntryKey, snapshot: TitleSnapshot, now: number): WatchlistState {
  const stamp = nextStamp(now, latestStamp(state));
  const removed = {...state.removed};
  delete removed[key];
  return prune({entries: {...state.entries, [key]: {addedAt: stamp, snapshot: cleanSnapshot(snapshot)}}, removed}, now);
}

export function fitsWatchlistBudget(state: WatchlistState): boolean {
  return liveCount(state) <= LIMITS.watchlist && utf8Bytes(encode(state)) <= WATCHLIST_BUDGET_BYTES;
}

export function addToWatchlist(key: EntryKey, snapshot: TitleSnapshot): AddResult {
  let result: AddResult = 'present';
  watchlistStore.mutate((state) => {
    if (watchlistHas(state, key)) return state;
    if (liveCount(state) >= LIMITS.watchlist) {
      result = 'full';
      return state;
    }
    const next = withEntry(state, key, snapshot, clock.now());
    if (utf8Bytes(encode(next)) > WATCHLIST_BUDGET_BYTES) {
      result = 'full';
      return state;
    }
    result = 'added';
    return next;
  });
  return result;
}

export function removeWatchlistKey(key: EntryKey): LibraryEntry | null {
  const removed = watchlistEntry(key);
  if (removed === null) return null;
  watchlistStore.mutate((state) => {
    const current = state.entries[key];
    if (current === undefined) return state;
    const now = clock.now();
    const entries = {...state.entries};
    delete entries[key];
    return prune({entries, removed: {...state.removed, [key]: nextStamp(now, latestStamp(state))}}, now);
  });
  return removed;
}

export function restoreWatchlistKey(entry: LibraryEntry): AddResult {
  return addToWatchlist(entry.key, entry.snapshot);
}

function payloadBytes(state: WatchlistState): number {
  return utf8Bytes(encode(state));
}

export function fillWatchlistSnapshot(key: EntryKey, fresh: TitleSnapshot): void {
  watchlistStore.mutate((state) => {
    const entry = state.entries[key];
    if (entry === undefined) return state;
    const snapshot = fillSnapshot(entry.snapshot, fresh);
    if (snapshot === entry.snapshot) return state;
    const next = {entries: {...state.entries, [key]: {addedAt: entry.addedAt, snapshot}}, removed: state.removed};
    return keepsBudget(next, state, payloadBytes, WATCHLIST_BUDGET_BYTES) ? next : state;
  });
}
