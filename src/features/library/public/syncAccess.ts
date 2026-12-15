import type {DiaryState, ListsState, RecentState, WatchlistState} from '@/core/domain/library';
import {normalize as normalizeDiary} from '@/core/domain/sync/diary';
import {normalize as normalizeLists, prune as pruneLists} from '@/core/domain/sync/lists';
import {normalize as normalizeRecent, prune as pruneRecent} from '@/core/domain/sync/recent';
import type {SyncedStoreAccess} from '@/core/domain/sync/types';
import {normalize as normalizeWatchlist, prune as pruneWatchlist} from '@/core/domain/sync/watchlist';
import {currentResolutions} from '../legacy/migrationStore';
import {clock} from '../stores/clock';
import {diaryStore} from '../stores/diaryStore';
import {listsStore} from '../stores/listsStore';
import {recentStore} from '../stores/recentStore';
import {watchlistStore} from '../stores/watchlistStore';

export interface LibrarySectionAccess<S> {
  access: SyncedStoreAccess<S>;
  normalize(state: S): S;
}

export const watchlistSyncAccess: LibrarySectionAccess<WatchlistState> = {
  access: watchlistStore.access,
  normalize: (state) => pruneWatchlist(normalizeWatchlist(state, currentResolutions()), clock.now()),
};

export const diarySyncAccess: LibrarySectionAccess<DiaryState> = {
  access: diaryStore.access,
  normalize: (state) => normalizeDiary(state, currentResolutions()),
};

export const listsSyncAccess: LibrarySectionAccess<ListsState> = {
  access: listsStore.access,
  normalize: (state) => pruneLists(normalizeLists(state, currentResolutions()), clock.now()),
};

export const recentSyncAccess: LibrarySectionAccess<RecentState> = {
  access: recentStore.access,
  normalize: (state) => pruneRecent(normalizeRecent(state, currentResolutions()), clock.now()),
};
