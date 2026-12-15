import type {SectionName} from './types';

export interface SectionRecord {
  remoteUpdateTime: string | null;
  syncedRev: number;
}

export interface SyncRecordShape {
  sections: Record<SectionName, SectionRecord>;
  lastSyncedAt: number | null;
  deleted: boolean;
  importPending: {attempts: number; nextAttemptAt: number} | null;
  v1CheckedAt: number | null;
}

export const SECTION_NAMES: readonly SectionName[] = ['watchlist', 'diary', 'lists', 'recent', 'preferences'];

export function emptySectionRecord(): SectionRecord {
  return {remoteUpdateTime: null, syncedRev: 0};
}

export function emptySyncRecord(): SyncRecordShape {
  return {
    sections: {
      watchlist: emptySectionRecord(),
      diary: emptySectionRecord(),
      lists: emptySectionRecord(),
      recent: emptySectionRecord(),
      preferences: emptySectionRecord(),
    },
    lastSyncedAt: null,
    deleted: false,
    importPending: null,
    v1CheckedAt: null,
  };
}
