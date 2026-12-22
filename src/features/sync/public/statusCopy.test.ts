import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import type {SectionName, SyncFailure, SyncStatus} from '@/core/domain/sync/types';
import {describeSyncStatus, SECTION_COPY_NAMES, SYNC_ACTION_COPY, syncedAgo, syncStatusTicks} from './statusCopy';

const NOW = Date.UTC(2026, 11, 1, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SRC = join(import.meta.dirname, '..', '..', '..');

function idle(lastSyncedAt: number | null, pending = false): SyncStatus {
  return {state: 'idle', lastSyncedAt, pending};
}

function failed(failure: SyncFailure, sections: SectionName[] = []): SyncStatus {
  return {state: 'error', failure, sections, lastSyncedAt: NOW - MINUTE, pending: true};
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
  });
}

test('status copy follows the A6.5 table', () => {
  assert.equal(describeSyncStatus({state: 'signed-out'}, NOW), null);
  assert.deepEqual(describeSyncStatus(idle(NOW - 30_000), NOW), {message: 'Synced just now', action: null});
  assert.deepEqual(describeSyncStatus(idle(NOW - 5 * MINUTE), NOW), {message: 'Synced 5 minutes ago', action: null});
  assert.deepEqual(describeSyncStatus({state: 'syncing', lastSyncedAt: NOW, pending: false}, NOW), {message: 'Syncing…', action: null});
  assert.deepEqual(describeSyncStatus(idle(NOW, true), NOW), {message: 'Changes will sync shortly', action: null});
  assert.deepEqual(describeSyncStatus({state: 'syncing', lastSyncedAt: NOW, pending: true}, NOW), {message: 'Changes will sync shortly', action: null});
  assert.deepEqual(describeSyncStatus(failed('offline'), NOW), {message: 'Waiting for a connection to sync', action: null});
  assert.deepEqual(describeSyncStatus(failed('denied'), NOW), {message: 'Sign in again to sync', action: 'sign-in'});
  assert.deepEqual(describeSyncStatus(failed('server'), NOW), {message: `Sync is having trouble. ${APP_NAME} will keep trying.`, action: 'retry'});
  assert.deepEqual(describeSyncStatus(failed('oversized', ['watchlist']), NOW), {message: 'Your watchlist is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(describeSyncStatus(failed('oversized', ['diary']), NOW), {message: 'Your diary is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(describeSyncStatus(failed('oversized', ['recent']), NOW), {message: 'Your recently viewed is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(describeSyncStatus(failed('newer-schema', ['recent']), NOW), {message: `Update ${APP_NAME} to sync your recently viewed.`, action: null});
  assert.deepEqual(describeSyncStatus(failed('newer-schema', ['preferences']), NOW), {message: `Update ${APP_NAME} to sync your settings.`, action: null});
  assert.deepEqual(describeSyncStatus({state: 'deleted'}, NOW), {message: 'Account deletion is in progress. Finish deleting your account or sign out.', action: null});
});

test('section names follow A6.5, with plural agreement and every failing section named', () => {
  assert.deepEqual(SECTION_COPY_NAMES, {watchlist: 'watchlist', diary: 'diary', lists: 'lists', recent: 'recently viewed', preferences: 'settings'});
  assert.equal(describeSyncStatus(failed('oversized', ['lists']), NOW)?.message, 'Your lists are too large to sync. Remove some items to continue.');
  assert.equal(describeSyncStatus(failed('oversized', ['watchlist', 'diary']), NOW)?.message, 'Your watchlist and diary are too large to sync. Remove some items to continue.');
  assert.equal(describeSyncStatus(failed('oversized', ['watchlist', 'diary', 'lists']), NOW)?.message, 'Your watchlist, diary and lists are too large to sync. Remove some items to continue.');
  assert.equal(describeSyncStatus(failed('newer-schema', ['watchlist', 'lists']), NOW)?.message, `Update ${APP_NAME} to sync your watchlist and lists.`);
});

test('a first run that has nothing to push reads Syncing until it completes', () => {
  assert.deepEqual(describeSyncStatus(idle(null), NOW), {message: 'Syncing…', action: null});
  assert.deepEqual(describeSyncStatus(idle(null, true), NOW), {message: 'Changes will sync shortly', action: null});
});

test('only a denied sync asks to sign in and only a server failure offers Try again', () => {
  const actions = (['offline', 'denied', 'server', 'oversized', 'newer-schema'] as const).map((failure) => [failure, describeSyncStatus(failed(failure, ['diary']), NOW)?.action]);
  assert.deepEqual(actions, [['offline', null], ['denied', 'sign-in'], ['server', 'retry'], ['oversized', null], ['newer-schema', null]]);
  assert.deepEqual(SYNC_ACTION_COPY, {signIn: 'Sign in', retry: 'Try again', syncNow: 'Sync now'});
});

test('the relative time reads just now under a minute, then minutes, hours and days', () => {
  assert.equal(syncedAgo(NOW - 59_999, NOW), 'Synced just now');
  assert.equal(syncedAgo(NOW + 5000, NOW), 'Synced just now');
  assert.equal(syncedAgo(NOW + 5 * MINUTE, NOW), 'Synced just now');
  assert.equal(syncedAgo(NOW - MINUTE, NOW), 'Synced 1 minute ago');
  assert.equal(syncedAgo(NOW - 5 * MINUTE, NOW), 'Synced 5 minutes ago');
  assert.equal(syncedAgo(NOW - 59 * MINUTE, NOW), 'Synced 59 minutes ago');
  assert.equal(syncedAgo(NOW - HOUR, NOW), 'Synced 1 hour ago');
  assert.equal(syncedAgo(NOW - 3 * HOUR, NOW), 'Synced 3 hours ago');
  assert.equal(syncedAgo(NOW - 25 * HOUR, NOW), 'Synced 1 day ago');
  assert.equal(syncedAgo(NOW - 30 * HOUR, NOW), 'Synced 1 day ago');
  assert.equal(syncedAgo(NOW - 3 * DAY, NOW), 'Synced 3 days ago');
  assert.equal(syncedAgo(Date.UTC(2026, 10, 12, 12), NOW), 'Synced 19 days ago');
  assert.equal(syncedAgo(Date.UTC(2025, 10, 12, 12), NOW), 'Synced 384 days ago');
});

test('only a settled idle status needs the minute tick', () => {
  assert.equal(syncStatusTicks(idle(NOW)), true);
  assert.equal(syncStatusTicks(idle(NOW, true)), false);
  assert.equal(syncStatusTicks(idle(null)), false);
  assert.equal(syncStatusTicks({state: 'syncing', lastSyncedAt: NOW, pending: false}), false);
  assert.equal(syncStatusTicks(failed('server')), false);
  assert.equal(syncStatusTicks({state: 'signed-out'}), false);
  assert.equal(syncStatusTicks({state: 'deleted'}), false);
});

test('the sync status copy has one source in src', () => {
  const lines = ['Synced just now', 'Changes will sync shortly', 'Waiting for a connection to sync', 'Sign in again to sync', 'will keep trying', 'too large to sync', 'Account deletion is in progress'];
  const owners = sourceFiles(SRC).filter((file) => {
    const source = readFileSync(file, 'utf8');
    return lines.some((line) => source.includes(line));
  });
  assert.deepEqual(owners.map((file) => relative(SRC, file)), [join('features', 'sync', 'public', 'statusCopy.ts')]);
});
