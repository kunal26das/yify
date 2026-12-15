import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {describeSyncStatus, syncedAgo} from './statusCopy';

const NOW = Date.UTC(2026, 11, 1, 12);

test('status copy follows the A6.5 table', () => {
  const base = {lastSyncedAt: NOW - 30_000, pending: false};
  assert.equal(describeSyncStatus({state: 'signed-out'}, NOW), null);
  assert.deepEqual(describeSyncStatus({state: 'idle', ...base}, NOW), {message: 'Synced just now', action: null});
  assert.deepEqual(describeSyncStatus({state: 'syncing', ...base}, NOW), {message: 'Syncing…', action: null});
  assert.deepEqual(describeSyncStatus({state: 'idle', ...base, pending: true}, NOW), {message: 'Changes will sync shortly', action: null});
  assert.deepEqual(describeSyncStatus({state: 'syncing', ...base, pending: true}, NOW), {message: 'Changes will sync shortly', action: null});
  const error = (failure: 'offline' | 'denied' | 'server' | 'oversized' | 'newer-schema', sections: ('watchlist' | 'diary' | 'lists' | 'recent' | 'preferences')[] = []) =>
    describeSyncStatus({state: 'error', failure, sections, ...base}, NOW);
  assert.deepEqual(error('offline'), {message: 'Waiting for a connection to sync', action: null});
  assert.deepEqual(error('denied'), {message: 'Sign in again to sync', action: 'sign-in'});
  assert.deepEqual(error('server'), {message: `Sync is having trouble. ${APP_NAME} will keep trying.`, action: null});
  assert.deepEqual(error('oversized', ['diary']), {message: 'Your diary is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(error('oversized', ['recent']), {message: 'Your recently viewed is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(error('newer-schema', ['preferences']), {message: `Update ${APP_NAME} to sync your settings.`, action: null});
  assert.deepEqual(error('newer-schema', ['watchlist', 'lists']), {message: `Update ${APP_NAME} to sync your watchlist and lists.`, action: null});
  assert.deepEqual(describeSyncStatus({state: 'deleted'}, NOW), {message: 'Account deletion is in progress. Finish deleting your account or sign out.', action: null});
});

test('the relative time reads naturally', () => {
  assert.equal(syncedAgo(NOW - 59_999, NOW), 'Synced just now');
  assert.equal(syncedAgo(NOW - 60_000, NOW), 'Synced 1 minute ago');
  assert.equal(syncedAgo(NOW - 5 * 60_000, NOW), 'Synced 5 minutes ago');
  assert.equal(syncedAgo(NOW - 3 * 3_600_000, NOW), 'Synced 3 hours ago');
  assert.equal(syncedAgo(NOW - 30 * 3_600_000, NOW), 'Synced yesterday');
  assert.equal(syncedAgo(NOW - 4 * 86_400_000, NOW), 'Synced 4 days ago');
  assert.equal(syncedAgo(Date.UTC(2026, 10, 12, 12), NOW), 'Synced on 12 Nov');
  assert.equal(syncedAgo(Date.UTC(2025, 10, 12, 12), NOW), 'Synced on 12 Nov 2025');
  assert.equal(syncedAgo(NOW + 5000, NOW), 'Synced just now');
});
