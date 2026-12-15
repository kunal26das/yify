import {useMemo} from 'react';
import type {DiaryState, ListsState, RecentState, WatchlistState} from '@/core/domain/library';
import type {MigrationState, Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {migrateLocalNow, retryLegacyNow, startLegacyRunner} from '../legacy/legacyRunner';
import {migrationStore} from '../legacy/migrationStore';
import {legacyStatus} from '../legacy/resolveLegacy';
import {diaryStore} from '../stores/diaryStore';
import {listsStore} from '../stores/listsStore';
import {recentStore} from '../stores/recentStore';
import {watchlistStore} from '../stores/watchlistStore';

const selectWatchlist = (record: Revisioned<WatchlistState>): WatchlistState => record.state;
const selectDiary = (record: Revisioned<DiaryState>): DiaryState => record.state;
const selectLists = (record: Revisioned<ListsState>): ListsState => record.state;
const selectRecent = (record: Revisioned<RecentState>): RecentState => record.state;

function selectMigration(state: MigrationState): MigrationState {
  return state;
}

function dismissNotice(): void {
  migrationStore.set((state) => (state.noticeShown ? state : {...state, noticeShown: true}));
}

export function migrateLocalV1(): void {
  migrateLocalNow();
}

export function startLegacyResolution(): void {
  startLegacyRunner();
}

export function retryLegacyResolution(): void {
  retryLegacyNow();
}

export function useLegacyMigrationStatus(): {unresolved: number; noticeVisible: boolean; dismissNotice(): void} {
  const watchlist = useStore(watchlistStore.store, selectWatchlist);
  const diary = useStore(diaryStore.store, selectDiary);
  const lists = useStore(listsStore.store, selectLists);
  const recent = useStore(recentStore.store, selectRecent);
  const migration = useStore(migrationStore, selectMigration);
  return useMemo(() => {
    const status = legacyStatus({watchlist, diary, lists, recent}, migration);
    return {unresolved: status.unresolved, noticeVisible: !migration.noticeShown && status.unresolved > 0 && status.pending === 0, dismissNotice};
  }, [watchlist, diary, lists, recent, migration]);
}
