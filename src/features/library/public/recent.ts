import {useCallback} from 'react';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import type {RecentEntry, RecentState, TitleSnapshot} from '@/core/domain/library';
import type {Revisioned} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {getPreferences} from '@/features/settings/public/preferences';
import {clearRecentState, liveRecent, recentStore, recordRecentView, removeRecentKey, restoreRecentKey, restoreRecentSnapshot} from '../stores/recentStore';

export function useRecent<T>(select: (entries: readonly (RecentEntry & {key: EntryKey})[]) => T, equals?: (a: T, b: T) => boolean): T {
  const derive = useCallback((record: Revisioned<RecentState>) => select(liveRecent(record.state)), [select]);
  return useStore(recentStore.store, derive, equals);
}

export function recordView(key: TitleKey, snapshot: TitleSnapshot): void {
  if (getPreferences().recentPaused) return;
  recordRecentView(key, snapshot);
}

export function removeRecent(key: EntryKey): RecentEntry | null {
  return removeRecentKey(key);
}

export function restoreRecent(key: EntryKey, entry: RecentEntry): void {
  restoreRecentKey(key, entry);
}

export function clearRecent(): RecentState {
  return clearRecentState();
}

export function restoreRecentState(state: RecentState): void {
  restoreRecentSnapshot(state);
}
