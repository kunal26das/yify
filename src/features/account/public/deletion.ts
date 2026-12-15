import {auth} from '@/core/platform/auth/firebaseAuth';
import {clearLocalAccountData, deleteRemoteAccountData, pauseSync, resumeSync} from '@/features/sync/public/sync';
import {accountDeleted} from '../accountEvents';
import type {DeleteAccountResult} from '../auth/deletion';
import {createAccountDeletion} from '../auth/deletion';
import {getSession} from './session';

export type {DeleteAccountResult};

const deletion = createAccountDeletion({
  currentUid: () => getSession().account?.uid ?? null,
  reauthenticate: () => auth.reauthenticate(),
  deleteUser: () => auth.deleteUser(),
  pauseSync,
  resumeSync,
  deleteRemoteAccountData,
  clearLocalAccountData,
  runAccountDeleted: (uid) => accountDeleted.run(uid),
});

export function deleteAccount(): Promise<DeleteAccountResult> {
  return deletion.deleteAccount();
}

export function finishAccountDeletion(): Promise<DeleteAccountResult> {
  return deletion.finishAccountDeletion();
}
