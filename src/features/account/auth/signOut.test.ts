import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AccountDeletedListener, Timers} from './accountDeleted';
import {ACCOUNT_DELETED_TIMEOUT_MS, createAccountDeletedRegistry} from './accountDeleted';
import {createSignOut} from './signOut';

test('sign-out hands the uid to sync before Firebase signs out', async () => {
  const calls: string[] = [];
  const signOut = createSignOut({
    currentUid: () => 'alice',
    prepareSignOut: async (uid) => {
      calls.push(`prepare:${uid}`);
    },
    signOut: async () => {
      calls.push('signOut');
    },
  });
  await signOut();
  assert.deepEqual(calls, ['prepare:alice', 'signOut']);
});

test('sign-out still signs out when sync preparation fails, and skips it when signed out', async () => {
  const calls: string[] = [];
  let uid: string | null = 'alice';
  const signOut = createSignOut({
    currentUid: () => uid,
    prepareSignOut: async () => {
      calls.push('prepare');
      throw new Error('push failed');
    },
    signOut: async () => {
      calls.push('signOut');
    },
  });
  await signOut();
  uid = null;
  await signOut();
  assert.deepEqual(calls, ['prepare', 'signOut', 'signOut']);
});

test('concurrent sign-outs share one run and a Firebase failure rejects', async () => {
  let runs = 0;
  const signOut = createSignOut({
    currentUid: () => 'alice',
    prepareSignOut: async () => undefined,
    signOut: async () => {
      runs += 1;
      throw new Error('Sign-out could not be completed');
    },
  });
  const results = await Promise.allSettled([signOut(), signOut()]);
  assert.equal(runs, 1);
  assert.deepEqual(results.map((result) => result.status), ['rejected', 'rejected']);
});

function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 0;
  const timers: Timers = {
    set: (callback) => {
      next += 1;
      pending.set(next, callback);
      return next;
    },
    clear: (handle) => {
      pending.delete(handle as number);
    },
  };
  return {timers, pending, fire: () => {
    for (const [handle, callback] of [...pending]) {
      pending.delete(handle);
      callback();
    }
  }};
}

test('account-deleted listeners all run, errors are swallowed and the wait ends with the last one', async () => {
  const {timers, pending} = manualTimers();
  const registry = createAccountDeletedRegistry(timers);
  const seen: string[] = [];
  registry.add(async (uid) => {
    seen.push(`async:${uid}`);
  });
  registry.add(() => {
    throw new Error('listener failed');
  });
  const remove = registry.add((uid) => {
    seen.push(`removed:${uid}`);
  });
  remove();
  await registry.run('alice');
  assert.deepEqual(seen, ['async:alice']);
  assert.equal(pending.size, 0);
});

test('a listener that never settles is abandoned after five seconds', async () => {
  const {timers, pending, fire} = manualTimers();
  const registry = createAccountDeletedRegistry(timers);
  const stuck: AccountDeletedListener = () => new Promise<void>(() => undefined);
  registry.add(stuck);
  let settled = false;
  const run = registry.run('alice').then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(pending.size, 1);
  assert.equal(ACCOUNT_DELETED_TIMEOUT_MS, 5000);
  fire();
  await run;
  assert.equal(settled, true);
});
