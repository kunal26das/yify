import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import type {SyncStatus} from '@/core/domain/sync/types';
import {relativeTime, syncLine, syncLineTicks} from './syncCopy.ts';

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const MINUTE = 60_000;

function idle(lastSyncedAt: number | null, pending = 0): SyncStatus {
  return {state: 'idle', lastSyncedAt, pending};
}

function failed(failure: Extract<SyncStatus, {state: 'error'}>['failure'], sections: Extract<SyncStatus, {state: 'error'}>['sections'] = []): SyncStatus {
  return {state: 'error', failure, sections, lastSyncedAt: NOW - MINUTE, pending: 1};
}

test('relative time reads just now under a minute, then minutes, hours and days', () => {
  assert.equal(relativeTime(NOW - 59_999, NOW), 'just now');
  assert.equal(relativeTime(NOW + 5 * MINUTE, NOW), 'just now');
  assert.equal(relativeTime(NOW - MINUTE, NOW), '1 minute ago');
  assert.equal(relativeTime(NOW - 59 * MINUTE, NOW), '59 minutes ago');
  assert.equal(relativeTime(NOW - 60 * MINUTE, NOW), '1 hour ago');
  assert.equal(relativeTime(NOW - 25 * 60 * MINUTE, NOW), '1 day ago');
  assert.equal(relativeTime(NOW - 3 * 24 * 60 * MINUTE, NOW), '3 days ago');
});

test('the sync line follows the A6.5 status copy table', () => {
  assert.equal(syncLine({state: 'signed-out'}, NOW), null);
  assert.deepEqual(syncLine(idle(NOW - 30_000), NOW), {text: 'Synced just now', action: null});
  assert.deepEqual(syncLine(idle(NOW - 5 * MINUTE), NOW), {text: 'Synced 5 minutes ago', action: null});
  assert.deepEqual(syncLine({state: 'syncing', lastSyncedAt: NOW, pending: 0}, NOW), {text: 'Syncing…', action: null});
  assert.deepEqual(syncLine(idle(NOW, 2), NOW), {text: 'Changes will sync shortly', action: null});
  assert.deepEqual(syncLine({state: 'syncing', lastSyncedAt: NOW, pending: 3}, NOW), {text: 'Changes will sync shortly', action: null});
  assert.deepEqual(syncLine(failed('offline'), NOW), {text: 'Waiting for a connection to sync', action: null});
  assert.deepEqual(syncLine(failed('denied'), NOW), {text: 'Sign in again to sync', action: 'sign-in'});
  assert.deepEqual(syncLine(failed('server'), NOW), {text: `Sync is having trouble. ${APP_NAME} will keep trying.`, action: 'retry'});
  assert.deepEqual(syncLine(failed('oversized', ['watchlist']), NOW), {text: 'Your watchlist is too large to sync. Remove some items to continue.', action: null});
  assert.deepEqual(syncLine(failed('newer-schema', ['recent']), NOW), {text: `Update ${APP_NAME} to sync your recently viewed.`, action: null});
  assert.deepEqual(syncLine(failed('newer-schema', ['preferences']), NOW), {text: `Update ${APP_NAME} to sync your settings.`, action: null});
  assert.deepEqual(syncLine({state: 'deleted'}, NOW), {text: 'Account deletion is in progress. Finish deleting your account or sign out.', action: null});
});

test('only a settled idle status needs the minute tick', () => {
  assert.equal(syncLineTicks(idle(NOW)), true);
  assert.equal(syncLineTicks(idle(NOW, 1)), false);
  assert.equal(syncLineTicks(idle(null)), false);
  assert.equal(syncLineTicks({state: 'syncing', lastSyncedAt: NOW, pending: 0}), false);
  assert.equal(syncLineTicks(failed('server')), false);
});
