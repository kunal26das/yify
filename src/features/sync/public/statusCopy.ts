import {APP_NAME} from '@/core/config/app';
import type {SectionName, SyncStatus} from '@/core/domain/sync/types';

export type SyncStatusAction = 'sign-in' | 'retry' | null;

export interface SyncStatusCopy {
  message: string;
  action: SyncStatusAction;
}

export const SECTION_COPY_NAMES: Readonly<Record<SectionName, string>> = {
  watchlist: 'watchlist',
  diary: 'diary',
  lists: 'lists',
  recent: 'recently viewed',
  preferences: 'settings',
};

export const SYNC_ACTION_COPY = {
  signIn: 'Sign in',
  retry: 'Try again',
  syncNow: 'Sync now',
} as const;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

export function syncedAgo(lastSyncedAt: number, now: number): string {
  const elapsed = Math.max(0, now - lastSyncedAt);
  if (elapsed < MINUTE_MS) return 'Synced just now';
  if (elapsed < HOUR_MS) return `Synced ${plural(Math.floor(elapsed / MINUTE_MS), 'minute')}`;
  if (elapsed < DAY_MS) return `Synced ${plural(Math.floor(elapsed / HOUR_MS), 'hour')}`;
  return `Synced ${plural(Math.floor(elapsed / DAY_MS), 'day')}`;
}

function sectionList(sections: readonly SectionName[]): string {
  const names = sections.map((section) => SECTION_COPY_NAMES[section]);
  if (names.length <= 1) return names[0] ?? 'library';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function tooLargeVerb(sections: readonly SectionName[]): string {
  return sections.length > 1 || sections[0] === 'lists' ? 'are' : 'is';
}

export function describeSyncStatus(status: SyncStatus, now: number): SyncStatusCopy | null {
  switch (status.state) {
    case 'signed-out':
      return null;
    case 'deleted':
      return {message: 'Account deletion is in progress. Finish deleting your account or sign out.', action: null};
    case 'syncing':
      return {message: status.pending ? 'Changes will sync shortly' : 'Syncing…', action: null};
    case 'idle':
      if (status.pending) return {message: 'Changes will sync shortly', action: null};
      return {message: status.lastSyncedAt === null ? 'Syncing…' : syncedAgo(status.lastSyncedAt, now), action: null};
    case 'error':
      switch (status.failure) {
        case 'offline':
          return {message: 'Waiting for a connection to sync', action: null};
        case 'denied':
          return {message: 'Sign in again to sync', action: 'sign-in'};
        case 'server':
          return {message: `Sync is having trouble. ${APP_NAME} will keep trying.`, action: 'retry'};
        case 'oversized':
          return {message: `Your ${sectionList(status.sections)} ${tooLargeVerb(status.sections)} too large to sync. Remove some items to continue.`, action: null};
        case 'newer-schema':
          return {message: `Update ${APP_NAME} to sync your ${sectionList(status.sections)}.`, action: null};
      }
  }
}

export function syncStatusTicks(status: SyncStatus): boolean {
  return status.state === 'idle' && !status.pending && status.lastSyncedAt !== null;
}
