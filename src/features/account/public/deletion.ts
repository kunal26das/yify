import {auth, reauthenticateWithOutcome} from '@/core/platform/auth/firebaseAuth';
import {createStore, useStore} from '@/core/store/createStore';
import {clearLocalAccountData, deleteRemoteAccountData, pauseSync, resumeSync} from '@/features/sync/public/sync';
import {accountDeleted} from '../accountEvents';
import type {DeleteAccountResult} from '../auth/deletion';
import {createAccountDeletion} from '../auth/deletion';
import {getSession, useSession} from './session';

export type {DeleteAccountResult};

const deletion = createAccountDeletion({
  currentUid: () => getSession().account?.uid ?? null,
  reauthenticate: () => reauthenticateWithOutcome(),
  deleteUser: () => auth.deleteUser(),
  pauseSync,
  resumeSync,
  deleteRemoteAccountData,
  clearLocalAccountData,
  runAccountDeleted: (uid) => accountDeleted.run(uid),
});

const incomplete = createStore<string | null>({load: () => null, serverState: null});

function selectIncomplete(uid: string | null): string | null {
  return uid;
}

async function remember(run: () => Promise<DeleteAccountResult>): Promise<DeleteAccountResult> {
  const uid = getSession().account?.uid ?? null;
  const result = await run();
  if (result === 'incomplete') incomplete.set(() => uid);
  if (result === 'deleted') incomplete.set(() => null);
  return result;
}

export function deleteAccount(): Promise<DeleteAccountResult> {
  return remember(() => deletion.deleteAccount());
}

export function finishAccountDeletion(): Promise<DeleteAccountResult> {
  return remember(() => deletion.finishAccountDeletion());
}

export function useDeletionIncomplete(): boolean {
  const uid = useSession().account?.uid ?? null;
  const pending = useStore(incomplete, selectIncomplete);
  return uid !== null && pending === uid;
}
