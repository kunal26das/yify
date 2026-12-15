import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {DeleteUserResult, ReauthOutcome} from '@/core/platform/auth/firebaseAuth';
import type {DeletionDependencies} from './deletion';
import {createAccountDeletion} from './deletion';

interface FakeOptions {
  uid?: string | null;
  reauth?: ReauthOutcome[];
  deleteUser?: DeleteUserResult[];
  remote?: 'ok' | 'failed';
  throwOn?: keyof DeletionDependencies;
}

function fake(options: FakeOptions = {}) {
  const calls: string[] = [];
  const reauth = [...(options.reauth ?? ['ok'])];
  const deletions = [...(options.deleteUser ?? ['deleted'])];
  let uid = options.uid === undefined ? 'alice' : options.uid;
  const guard = (name: keyof DeletionDependencies) => {
    if (options.throwOn === name) throw new Error(`${name} failed`);
  };
  const deps: DeletionDependencies = {
    currentUid: () => uid,
    reauthenticate: async () => {
      calls.push('reauthenticate');
      guard('reauthenticate');
      return reauth.shift() ?? 'cancelled';
    },
    deleteUser: async () => {
      calls.push('deleteUser');
      guard('deleteUser');
      const result = deletions.shift() ?? 'failed';
      if (result === 'deleted') uid = null;
      return result;
    },
    pauseSync: async () => {
      calls.push('pauseSync');
      guard('pauseSync');
    },
    resumeSync: () => {
      calls.push('resumeSync');
    },
    deleteRemoteAccountData: async (target) => {
      calls.push(`deleteRemote:${target}`);
      guard('deleteRemoteAccountData');
      return options.remote ?? 'ok';
    },
    clearLocalAccountData: (target) => {
      calls.push(`clearLocal:${target}`);
      guard('clearLocalAccountData');
    },
    runAccountDeleted: async (target) => {
      calls.push(`accountDeleted:${target}`);
    },
  };
  return {calls, deletion: createAccountDeletion(deps), setUid: (next: string | null) => {
    uid = next;
  }};
}

test('deletion runs the A6.7 steps in order: reauthenticate, pause, remote data, Firebase user, local data, listeners', async () => {
  const {calls, deletion} = fake();
  assert.equal(await deletion.deleteAccount(), 'deleted');
  assert.deepEqual(calls, [
    'reauthenticate',
    'pauseSync',
    'deleteRemote:alice',
    'deleteUser',
    'clearLocal:alice',
    'accountDeleted:alice',
    'resumeSync',
  ]);
});

test('a cancelled reauthentication changes nothing', async () => {
  const {calls, deletion} = fake({reauth: ['cancelled']});
  assert.equal(await deletion.deleteAccount(), 'cancelled');
  assert.deepEqual(calls, ['reauthenticate']);
});

test('a failed reauthentication reports failure and stops before anything is deleted', async () => {
  const {calls, deletion} = fake({reauth: ['failed']});
  assert.equal(await deletion.deleteAccount(), 'failed');
  assert.deepEqual(calls, ['reauthenticate']);
});

test('a pause that fails still resumes sync and reports failure', async () => {
  const {calls, deletion} = fake({throwOn: 'pauseSync'});
  assert.equal(await deletion.deleteAccount(), 'failed');
  assert.deepEqual(calls, ['reauthenticate', 'pauseSync', 'resumeSync']);
  const finishing = fake({throwOn: 'pauseSync'});
  assert.equal(await finishing.deletion.finishAccountDeletion(), 'failed');
  assert.deepEqual(finishing.calls, ['pauseSync', 'resumeSync']);
});

test('reauthenticating as a different account cancels the deletion', async () => {
  const {calls, deletion, setUid} = fake();
  const result = deletion.deleteAccount();
  setUid('mallory');
  assert.equal(await result, 'cancelled');
  assert.deepEqual(calls, ['reauthenticate']);
});

test('a failed remote deletion keeps the Firebase account and the local data, and resumes sync', async () => {
  const {calls, deletion} = fake({remote: 'failed'});
  assert.equal(await deletion.deleteAccount(), 'failed');
  assert.deepEqual(calls, ['reauthenticate', 'pauseSync', 'deleteRemote:alice', 'resumeSync']);
});

test('a throwing step reports failure and still resumes sync', async () => {
  const {calls, deletion} = fake({throwOn: 'deleteRemoteAccountData'});
  assert.equal(await deletion.deleteAccount(), 'failed');
  assert.deepEqual(calls, ['reauthenticate', 'pauseSync', 'deleteRemote:alice', 'resumeSync']);
});

test('requires-recent-login reauthenticates once and retries the Firebase deletion', async () => {
  const {calls, deletion} = fake({reauth: ['ok', 'ok'], deleteUser: ['requires-recent-login', 'deleted']});
  assert.equal(await deletion.deleteAccount(), 'deleted');
  assert.deepEqual(calls, [
    'reauthenticate',
    'pauseSync',
    'deleteRemote:alice',
    'deleteUser',
    'reauthenticate',
    'deleteUser',
    'clearLocal:alice',
    'accountDeleted:alice',
    'resumeSync',
  ]);
});

test('cancelling or failing the second reauthentication leaves the deletion incomplete with local data intact', async () => {
  for (const second of ['cancelled', 'failed'] as const) {
    const {calls, deletion} = fake({reauth: ['ok', second], deleteUser: ['requires-recent-login']});
    assert.equal(await deletion.deleteAccount(), 'incomplete', second);
    assert.equal(calls.includes('clearLocal:alice'), false, second);
    assert.equal(calls.filter((call) => call === 'deleteUser').length, 1, second);
    assert.equal(calls.at(-1), 'resumeSync', second);
  }
});

test('a failed Firebase deletion is incomplete and finishing retries only that step', async () => {
  const {calls, deletion} = fake({deleteUser: ['failed', 'deleted']});
  assert.equal(await deletion.deleteAccount(), 'incomplete');
  calls.length = 0;
  assert.equal(await deletion.finishAccountDeletion(), 'deleted');
  assert.deepEqual(calls, ['pauseSync', 'deleteUser', 'clearLocal:alice', 'accountDeleted:alice', 'resumeSync']);
});

test('the account still counts as deleted when clearing local data throws', async () => {
  const {calls, deletion} = fake({throwOn: 'clearLocalAccountData'});
  assert.equal(await deletion.deleteAccount(), 'deleted');
  assert.deepEqual(calls.slice(-3), ['clearLocal:alice', 'accountDeleted:alice', 'resumeSync']);
});

test('without a signed-in account nothing runs', async () => {
  const {calls, deletion} = fake({uid: null});
  assert.equal(await deletion.deleteAccount(), 'failed');
  assert.equal(await deletion.finishAccountDeletion(), 'failed');
  assert.deepEqual(calls, []);
});

test('concurrent requests share one run', async () => {
  const {calls, deletion} = fake();
  const [first, second] = await Promise.all([deletion.deleteAccount(), deletion.deleteAccount()]);
  assert.equal(first, 'deleted');
  assert.equal(second, 'deleted');
  assert.equal(calls.filter((call) => call === 'reauthenticate').length, 1);
});
