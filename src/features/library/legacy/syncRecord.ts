import type {SyncRecord} from '@/core/storage/keys';

export function emptySyncRecord(): SyncRecord {
  const section = {remoteUpdateTime: null, syncedRev: 0};
  return {
    sections: {watchlist: {...section}, diary: {...section}, lists: {...section}, recent: {...section}, preferences: {...section}},
    lastSyncedAt: null,
    deleted: false,
    importPending: null,
    v1CheckedAt: null,
  };
}
