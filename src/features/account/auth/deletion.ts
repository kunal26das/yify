import type {DeleteUserResult} from '@/core/platform/auth/firebaseAuth';

export type DeleteAccountResult = 'deleted' | 'cancelled' | 'failed' | 'incomplete';

export interface DeletionDependencies {
  currentUid(): string | null;
  reauthenticate(): Promise<boolean>;
  deleteUser(): Promise<DeleteUserResult>;
  pauseSync(): Promise<void>;
  resumeSync(): void;
  deleteRemoteAccountData(uid: string): Promise<'ok' | 'failed'>;
  clearLocalAccountData(uid: string): void;
  runAccountDeleted(uid: string): Promise<void>;
}

export interface AccountDeletion {
  deleteAccount(): Promise<DeleteAccountResult>;
  finishAccountDeletion(): Promise<DeleteAccountResult>;
}

export function createAccountDeletion(deps: DeletionDependencies): AccountDeletion {
  let running: Promise<DeleteAccountResult> | null = null;

  const removeFirebaseUser = async (): Promise<boolean> => {
    const first = await deps.deleteUser();
    if (first === 'deleted') return true;
    if (first !== 'requires-recent-login') return false;
    if (!(await deps.reauthenticate())) return false;
    return (await deps.deleteUser()) === 'deleted';
  };

  const clearLocal = (uid: string): void => {
    try {
      deps.clearLocalAccountData(uid);
    } catch {
      return;
    }
  };

  const complete = async (uid: string): Promise<DeleteAccountResult> => {
    if (!(await removeFirebaseUser())) return 'incomplete';
    clearLocal(uid);
    await deps.runAccountDeleted(uid);
    return 'deleted';
  };

  const paused = async (work: () => Promise<DeleteAccountResult>): Promise<DeleteAccountResult> => {
    await deps.pauseSync();
    try {
      return await work();
    } finally {
      deps.resumeSync();
    }
  };

  const once = (work: () => Promise<DeleteAccountResult>): Promise<DeleteAccountResult> => {
    running ??= work().catch((): DeleteAccountResult => 'failed').finally(() => {
      running = null;
    });
    return running;
  };

  return {
    deleteAccount: () => once(async () => {
      const uid = deps.currentUid();
      if (uid === null) return 'failed';
      if (!(await deps.reauthenticate())) return 'cancelled';
      if (deps.currentUid() !== uid) return 'cancelled';
      return paused(async () => {
        if ((await deps.deleteRemoteAccountData(uid)) !== 'ok') return 'failed';
        return complete(uid);
      });
    }),
    finishAccountDeletion: () => once(async () => {
      const uid = deps.currentUid();
      return uid === null ? 'failed' : paused(() => complete(uid));
    }),
  };
}
