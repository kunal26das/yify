import type {FirestoreRest} from '@/core/platform/firestore/rest';
import {FirestoreError} from '@/core/platform/firestore/rest';

export const REMOTE_SECTIONS: readonly string[] = ['watchlist', 'diary', 'lists', 'recent', 'preferences', 'meta'];
export const BARRIER_ATTEMPTS = 3;

export interface DeletionDeps {
  rest: FirestoreRest;
  getToken(forceRefresh: boolean): Promise<string | null>;
  now(): number;
}

async function withToken<T>(deps: DeletionDeps, state: {token: string | null; refreshed: boolean}, call: (token: string) => Promise<T>): Promise<T> {
  state.token ??= await deps.getToken(false);
  if (state.token === null) throw new FirestoreError('unauthenticated', 401);
  try {
    return await call(state.token);
  } catch (error) {
    if (!(error instanceof FirestoreError) || error.failure !== 'unauthenticated' || state.refreshed) throw error;
    state.refreshed = true;
    state.token = await deps.getToken(true);
    if (state.token === null) throw error;
    return call(state.token);
  }
}

async function writeBarrier(deps: DeletionDeps, uid: string, state: {token: string | null; refreshed: boolean}): Promise<boolean> {
  for (let attempt = 0; attempt < BARRIER_ATTEMPTS; attempt += 1) {
    const barrier = await withToken(deps, state, (token) => deps.rest.readBarrier(uid, token));
    if (barrier.deleting) return true;
    try {
      await withToken(deps, state, (token) => deps.rest.writeBarrier(uid, token, deps.now(), barrier.updateTime === null ? {exists: false} : {updateTime: barrier.updateTime}));
      return true;
    } catch (error) {
      if (!(error instanceof FirestoreError) || error.failure !== 'conflict') throw error;
    }
  }
  return false;
}

export async function deleteRemoteData(deps: DeletionDeps, uid: string): Promise<'ok' | 'failed'> {
  const state = {token: null as string | null, refreshed: false};
  try {
    if (!(await writeBarrier(deps, uid, state))) return 'failed';
    for (const section of REMOTE_SECTIONS) {
      await withToken(deps, state, (token) => deps.rest.deleteDocument(`users/${uid}/sections/${section}`, token));
    }
    await withToken(deps, state, (token) => deps.rest.deleteDocument(`users/${uid}`, token));
    return 'ok';
  } catch {
    return 'failed';
  }
}
