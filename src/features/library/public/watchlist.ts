import {useCallback} from 'react';
import type {EntryKey} from '@/core/domain/keys';
import type {LibraryEntry, TitleSnapshot, WatchlistState} from '@/core/domain/library';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {LIMIT_COPY} from '../copy';
import {addToWatchlist, liveWatchlist, removeWatchlistKey, restoreWatchlistKey, watchlistHas, watchlistStore} from '../stores/watchlistStore';

export type ToggleResult = 'added' | 'removed' | 'full';

function reportFull(): 'full' {
  showSnackbar({message: LIMIT_COPY.watchlistFull, duration: 'long'});
  return 'full';
}

export function useWatchlist<T>(select: (entries: readonly LibraryEntry[]) => T, equals?: (a: T, b: T) => boolean): T {
  const derive = useCallback((record: Revisioned<WatchlistState>) => select(liveWatchlist(record.state)), [select]);
  return useStore(watchlistStore.store, derive, equals);
}

export function useInWatchlist(key: EntryKey): boolean {
  const derive = useCallback((record: Revisioned<WatchlistState>) => watchlistHas(record.state, key), [key]);
  return useStore(watchlistStore.store, derive);
}

export function toggleWatchlist(key: EntryKey, snapshot: TitleSnapshot): ToggleResult {
  if (removeWatchlistKey(key) !== null) return 'removed';
  return addToWatchlist(key, snapshot) === 'full' ? reportFull() : 'added';
}

export function removeFromWatchlist(key: EntryKey): LibraryEntry | null {
  return removeWatchlistKey(key);
}

export function restoreWatchlistEntry(entry: LibraryEntry): void {
  if (restoreWatchlistKey(entry) === 'full') reportFull();
}
