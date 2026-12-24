import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Account, AuthSession} from '@/core/domain/account';
import type {ReauthOutcome} from '@/core/platform/auth/firebaseAuth';
import type {DeleteAccountResult} from '@/features/account/public/deletion';
import {React, act, createKit, render, spy} from '../../../core/ui/testing/kit.mts';

const ACCOUNT: Account = {uid: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', photoUrl: null};
const SIGNED_IN: AuthSession = {ready: true, signingIn: false, available: true, account: ACCOUNT, error: null};

interface Deferred<Value> {
  promise: Promise<Value>;
  resolve: (value: Value) => void;
}

function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((done) => {
    resolve = done;
  });
  return {promise, resolve};
}

function loadDeletion({opensBrowser, reauth}: {opensBrowser: boolean; reauth: Deferred<ReauthOutcome>}) {
  const kit = createKit();
  const showBrowserWaiting = spy();
  const dismissSnackbar = spy();
  const auth = {signInOpensBrowser: () => opensBrowser, cancelSignIn: spy(), deleteUser: spy(async () => 'deleted')};
  const reauthenticateWithOutcome = spy(() => reauth.promise);
  const sync = {
    pauseSync: spy(async () => undefined),
    resumeSync: spy(),
    deleteRemoteAccountData: spy(async () => 'ok'),
    clearLocalAccountData: spy(),
  };
  const deletion = kit.load<typeof import('@/features/account/public/deletion')>('src/features/account/public/deletion.ts', {
    '@/core/platform/auth/firebaseAuth': {auth, reauthenticateWithOutcome},
    '@/core/ui/components/SnackbarHost': {dismissSnackbar},
    '@/features/sync/public/sync': sync,
    './session': {getSession: () => SIGNED_IN, useSession: () => SIGNED_IN, showBrowserWaiting, BROWSER_SIGN_IN_SNACKBAR: 'account.browser-sign-in'},
  });
  const seen: {current: boolean | null} = {current: null};
  function Probe() {
    seen.current = deletion.useConfirmingInBrowser();
    return null;
  }
  const view = render(React.createElement(Probe));
  return {deletion, auth, sync, showBrowserWaiting, dismissSnackbar, reauthenticateWithOutcome, seen, view};
}

test('on desktop the deletion confirms in the browser with a cancel action, then deletes', async () => {
  const reauth = deferred<ReauthOutcome>();
  const loaded = loadDeletion({opensBrowser: true, reauth});
  let result: Promise<DeleteAccountResult> | undefined;
  await act(async () => {
    result = loaded.deletion.deleteAccount();
  });
  assert.equal(loaded.seen.current, true);
  assert.deepEqual(loaded.showBrowserWaiting.calls, [["Continue in your browser to confirm it's you."]]);
  loaded.deletion.cancelBrowserConfirmation();
  assert.equal(loaded.auth.cancelSignIn.calls.length, 1);
  await act(async () => {
    reauth.resolve('ok');
    await reauth.promise;
  });
  assert.equal(await result, 'deleted');
  assert.equal(loaded.seen.current, false);
  assert.deepEqual(loaded.dismissSnackbar.calls, [['account.browser-sign-in']]);
  assert.equal(loaded.auth.deleteUser.calls.length, 1);
  loaded.view.unmount();
});

test('a cancelled browser confirmation deletes nothing and clears the waiting state', async () => {
  const reauth = deferred<ReauthOutcome>();
  const loaded = loadDeletion({opensBrowser: true, reauth});
  let result: Promise<DeleteAccountResult> | undefined;
  await act(async () => {
    result = loaded.deletion.deleteAccount();
  });
  await act(async () => {
    reauth.resolve('cancelled');
    await reauth.promise;
  });
  assert.equal(await result, 'cancelled');
  assert.equal(loaded.seen.current, false);
  assert.equal(loaded.auth.deleteUser.calls.length, 0);
  assert.equal(loaded.sync.deleteRemoteAccountData.calls.length, 0);
  loaded.view.unmount();
});

test('the web and phones reauthenticate as before, without the browser snackbar', async () => {
  const reauth = deferred<ReauthOutcome>();
  const loaded = loadDeletion({opensBrowser: false, reauth});
  let result: Promise<DeleteAccountResult> | undefined;
  await act(async () => {
    result = loaded.deletion.deleteAccount();
  });
  assert.equal(loaded.seen.current, false);
  await act(async () => {
    reauth.resolve('ok');
    await reauth.promise;
  });
  assert.equal(await result, 'deleted');
  assert.equal(loaded.showBrowserWaiting.calls.length, 0);
  assert.equal(loaded.dismissSnackbar.calls.length, 0);
  loaded.view.unmount();
});
