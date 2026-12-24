import {useCallback, useSyncExternalStore} from 'react';
import type {SyncStatus} from '@/core/domain/sync/types';
import {deleteRemote, SIGN_OUT_DEADLINE_MS, startSyncRuntime, syncEngine} from '../runtime';

const SIGNED_OUT: SyncStatus = {state: 'signed-out'};
const V1_IMPORT_IDLE = {lastImportedAt: null, running: false};

function subscribe(listener: () => void): () => void {
  return syncEngine().subscribe(listener);
}

export function useSyncStatus(): SyncStatus {
  const snapshot = useCallback(() => syncEngine().status(), []);
  const server = useCallback(() => SIGNED_OUT, []);
  return useSyncExternalStore(subscribe, snapshot, server);
}

export function syncNow(): void {
  void syncEngine().trigger('manual');
}

export function startSync(): void {
  startSyncRuntime();
}

export async function prepareSignOut(uid: string): Promise<void> {
  await syncEngine().prepareSignOut(uid, SIGN_OUT_DEADLINE_MS);
}

export async function pauseSync(): Promise<void> {
  await syncEngine().pause();
}

export function resumeSync(): void {
  syncEngine().resume();
}

export async function deleteRemoteAccountData(uid: string): Promise<'ok' | 'failed'> {
  const result = await deleteRemote(uid);
  if (result === 'ok') syncEngine().markDeleted(uid);
  return result;
}

export function clearLocalAccountData(uid: string): void {
  syncEngine().clearLocal(uid);
}

export function useV1ImportStatus(): {lastImportedAt: number | null; running: boolean} {
  const snapshot = useCallback(() => syncEngine().importStatus(), []);
  const server = useCallback(() => V1_IMPORT_IDLE, []);
  return useSyncExternalStore(subscribe, snapshot, server);
}

export async function importV1Again(): Promise<'ok' | 'failed'> {
  return syncEngine().importAgain();
}
