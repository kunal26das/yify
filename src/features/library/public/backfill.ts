import type {EntryKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import {cleanSnapshot} from '@/core/domain/sync/snapshot';
import {fillDiarySnapshots} from '../stores/diaryStore';
import {fillListSnapshots} from '../stores/listsStore';
import {fillRecentSnapshot} from '../stores/recentStore';
import {fillWatchlistSnapshot} from '../stores/watchlistStore';

export function backfillSnapshot(key: EntryKey, snapshot: TitleSnapshot): void {
  const fresh = cleanSnapshot(snapshot);
  fillWatchlistSnapshot(key, fresh);
  fillListSnapshots(key, fresh);
  fillDiarySnapshots(key, fresh);
  fillRecentSnapshot(key, fresh);
}
