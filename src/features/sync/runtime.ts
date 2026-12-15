import {auth} from '@/core/platform/auth/firebaseAuth';
import {subscribeForeground} from '@/core/platform/appState';
import {createFirestoreRest} from '@/core/platform/firestore/rest';
import {isOnline, subscribeOnline} from '@/core/platform/network';
import {kv} from '@/core/storage/kv';
import {subscribeUid} from '@/features/account/public/session';
import {createAdapters, localV1Sources} from './adapters';
import {deleteRemoteData} from './deletion';
import type {SyncEngine} from './engine';
import {createSyncEngine, sectionHandle} from './engine';
import {importV1} from './importV1';

export const SIGN_OUT_DEADLINE_MS = 5000;

let engine: SyncEngine | null = null;
let started = false;
const rest = createFirestoreRest();

export function syncEngine(): SyncEngine {
  if (engine !== null) return engine;
  const adapters = createAdapters();
  const getToken = (forceRefresh: boolean): Promise<string | null> => auth.getIdToken(forceRefresh);
  engine = createSyncEngine({
    sections: [
      sectionHandle(adapters.watchlist),
      sectionHandle(adapters.diary),
      sectionHandle(adapters.lists),
      sectionHandle(adapters.recent),
      sectionHandle(adapters.preferences),
    ],
    rest,
    kv,
    getToken,
    importV1: (request) => importV1({rest, adapters, localSources: localV1Sources}, request),
    now: () => Date.now(),
    random: () => Math.random(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isOnline,
  });
  return engine;
}

export function startSyncRuntime(): void {
  if (started) return;
  started = true;
  const current = syncEngine();
  subscribeUid((uid) => current.setUid(uid));
  subscribeForeground((active) => {
    void current.trigger(active ? 'foreground' : 'background');
  });
  subscribeOnline((online) => {
    if (online) void current.trigger('online');
  });
}

export function deleteRemote(uid: string): Promise<'ok' | 'failed'> {
  return deleteRemoteData({rest, getToken: (force) => auth.getIdToken(force), now: () => Date.now()}, uid);
}
