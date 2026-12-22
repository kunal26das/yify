import {APP_NAME} from '@/core/config/app';
import type {SectionName, SyncStatus} from '@/core/domain/sync/types';

export type SyncAction = 'retry' | 'sign-in' | null;

export interface SyncLine {
  text: string;
  action: SyncAction;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SECTION_COPY: Readonly<Record<SectionName, string>> = {
  watchlist: 'watchlist',
  diary: 'diary',
  lists: 'lists',
  recent: 'recently viewed',
  preferences: 'settings',
};

export const SYNC_COPY = {
  syncing: 'Syncing…',
  pending: 'Changes will sync shortly',
  offline: 'Waiting for a connection to sync',
  denied: 'Sign in again to sync',
  server: `Sync is having trouble. ${APP_NAME} will keep trying.`,
  deleted: 'Account deletion is in progress. Finish deleting your account or sign out.',
  retry: 'Try again',
  signIn: 'Sign in',
  syncNow: 'Sync now',
} as const;

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

export function relativeTime(then: number, now: number): string {
  const elapsed = Math.max(0, now - then);
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return plural(Math.floor(elapsed / MINUTE), 'minute');
  if (elapsed < DAY) return plural(Math.floor(elapsed / HOUR), 'hour');
  return plural(Math.floor(elapsed / DAY), 'day');
}

function sectionName(sections: readonly SectionName[]): string {
  return SECTION_COPY[sections[0] ?? 'watchlist'];
}

export function syncLine(status: SyncStatus, now: number): SyncLine | null {
  switch (status.state) {
    case 'signed-out':
      return null;
    case 'deleted':
      return {text: SYNC_COPY.deleted, action: null};
    case 'syncing':
      return {text: status.pending ? SYNC_COPY.pending : SYNC_COPY.syncing, action: null};
    case 'idle':
      if (status.pending || status.lastSyncedAt === null) return {text: SYNC_COPY.pending, action: null};
      return {text: `Synced ${relativeTime(status.lastSyncedAt, now)}`, action: null};
    case 'error':
      switch (status.failure) {
        case 'offline':
          return {text: SYNC_COPY.offline, action: null};
        case 'denied':
          return {text: SYNC_COPY.denied, action: 'sign-in'};
        case 'server':
          return {text: SYNC_COPY.server, action: 'retry'};
        case 'oversized':
          return {text: `Your ${sectionName(status.sections)} is too large to sync. Remove some items to continue.`, action: null};
        case 'newer-schema':
          return {text: `Update ${APP_NAME} to sync your ${sectionName(status.sections)}.`, action: null};
      }
  }
}

export function syncLineTicks(status: SyncStatus): boolean {
  return status.state === 'idle' && !status.pending && status.lastSyncedAt !== null;
}
