import {APP_NAME} from '@/core/config/app';
import type {SectionName, SyncStatus} from '@/core/domain/sync/types';

export interface SyncStatusCopy {
  message: string;
  action: 'sign-in' | null;
}

export const SECTION_COPY_NAMES: Record<SectionName, string> = {
  watchlist: 'watchlist',
  diary: 'diary',
  lists: 'lists',
  recent: 'recently viewed',
  preferences: 'settings',
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

export function syncedAgo(lastSyncedAt: number, now: number): string {
  const elapsed = Math.max(0, now - lastSyncedAt);
  if (elapsed < MINUTE_MS) return 'Synced just now';
  if (elapsed < HOUR_MS) return `Synced ${plural(Math.floor(elapsed / MINUTE_MS), 'minute')}`;
  if (elapsed < DAY_MS) return `Synced ${plural(Math.floor(elapsed / HOUR_MS), 'hour')}`;
  if (elapsed < 2 * DAY_MS) return 'Synced yesterday';
  if (elapsed < 7 * DAY_MS) return `Synced ${plural(Math.floor(elapsed / DAY_MS), 'day')}`;
  const date = new Date(lastSyncedAt);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `Synced on ${date.getDate()} ${MONTHS[date.getMonth()]}${sameYear ? '' : ` ${date.getFullYear()}`}`;
}

function sectionList(sections: readonly SectionName[]): string {
  const names = sections.map((section) => SECTION_COPY_NAMES[section]);
  if (names.length <= 1) return names[0] ?? 'library';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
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
          return {message: `Sync is having trouble. ${APP_NAME} will keep trying.`, action: null};
        case 'oversized':
          return {message: `Your ${sectionList(status.sections)} ${status.sections.length > 1 || status.sections[0] === 'lists' ? 'are' : 'is'} too large to sync. Remove some items to continue.`, action: null};
        case 'newer-schema':
          return {message: `Update ${APP_NAME} to sync your ${sectionList(status.sections)}.`, action: null};
      }
  }
}
