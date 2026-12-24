const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, hosts, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const {APP_NAME} = loadTs('src/core/config/app.ts');
const SIGNED_OUT = {ready: true, signingIn: false, available: true, account: null, error: null};
const ACCOUNT = {uid: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', photoUrl: null};
const SIGNED_IN = {...SIGNED_OUT, account: ACCOUNT};

function pressables(root, label) {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label));
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return {promise, resolve};
}

function loadScreen({session = SIGNED_IN, status = {state: 'syncing', lastSyncedAt: null, pending: 0}, incomplete = false, deleteResult, finishResult = 'deleted', importResult = 'ok', confirming = {current: false}} = {}) {
  const kit = createKit();
  const confirm = spy();
  const showSnackbar = spy();
  const syncNow = spy();
  const signOut = spy(async () => undefined);
  const importV1Again = spy(async () => importResult);
  const deleteAccount = spy(() => deleteResult.promise);
  const finishAccountDeletion = spy(async () => finishResult);
  const cancelBrowserConfirmation = spy();
  const sessionModule = {useSession: () => session, getSession: () => session, signIn: async () => false, dismissSignInError: () => undefined, signInOpensBrowser: () => false};
  const {AccountSettingsScreen} = kit.load('src/features/account/screens/AccountSettingsScreen.tsx', {
    'expo-router': {...kit.mocks['expo-router'], Redirect: (props) => React.createElement('Redirect', props)},
    '@/core/ui/components/ConfirmDialog': {useConfirm: () => confirm},
    '@/core/ui/components/SnackbarHost': {showSnackbar},
    '@/features/sync/public/sync': {useSyncStatus: () => status, syncNow, importV1Again, useV1ImportStatus: () => ({lastImportedAt: null, running: false})},
    '../public/deletion': {deleteAccount, finishAccountDeletion, useDeletionIncomplete: () => incomplete, useConfirmingInBrowser: () => confirming.current, cancelBrowserConfirmation},
    '../public/session': sessionModule,
    './session': sessionModule,
    '../public/signOut': {signOut},
  });
  return {kit, AccountSettingsScreen, confirm, showSnackbar, syncNow, signOut, importV1Again, deleteAccount, finishAccountDeletion, cancelBrowserConfirmation};
}

function loadScreenWithDeletion(reauthOutcome) {
  const kit = createKit();
  const showSnackbar = spy();
  const sync = {
    useSyncStatus: () => ({state: 'idle', lastSyncedAt: null, pending: 0}),
    syncNow: spy(),
    importV1Again: spy(async () => 'ok'),
    useV1ImportStatus: () => ({lastImportedAt: null, running: false}),
    pauseSync: spy(async () => undefined),
    resumeSync: spy(),
    deleteRemoteAccountData: spy(async () => 'ok'),
    clearLocalAccountData: spy(),
  };
  const firebaseAuth = {auth: {deleteUser: spy(async () => 'deleted'), signInOpensBrowser: () => false, cancelSignIn: spy()}, reauthenticateWithOutcome: spy(async () => reauthOutcome)};
  const sessionModule = {useSession: () => SIGNED_IN, getSession: () => SIGNED_IN, signIn: async () => false, dismissSignInError: () => undefined, signInOpensBrowser: () => false};
  const {AccountSettingsScreen} = kit.load('src/features/account/screens/AccountSettingsScreen.tsx', {
    'expo-router': {...kit.mocks['expo-router'], Redirect: (props) => React.createElement('Redirect', props)},
    '@/core/ui/components/ConfirmDialog': {useConfirm: () => spy()},
    '@/core/ui/components/SnackbarHost': {showSnackbar},
    '@/core/platform/auth/firebaseAuth': firebaseAuth,
    '@/features/sync/public/sync': sync,
    '../public/session': sessionModule,
    './session': sessionModule,
    '../public/signOut': {signOut: spy(async () => undefined)},
  });
  return {kit, AccountSettingsScreen, showSnackbar, sync, firebaseAuth};
}

function modal(root) {
  return hosts(root, 'Modal')[0];
}

function sheetOpen(root) {
  return root.findAll((node) => typeof node.type === 'function' && node.type.name === 'Sheet')[0].props.open;
}

test('signed out, the account page redirects to You', () => {
  const {AccountSettingsScreen} = loadScreen({session: SIGNED_OUT});
  const view = render(React.createElement(AccountSettingsScreen));
  assert.deepEqual(hosts(view.root, 'Redirect').map((node) => node.props.href), ['/you']);
  assert.equal(texts(view.root).includes('Sign out'), false);
  view.unmount();
});

test('the page waits for the session before deciding', () => {
  const {AccountSettingsScreen} = loadScreen({session: {...SIGNED_OUT, ready: false}});
  const view = render(React.createElement(AccountSettingsScreen));
  assert.equal(hosts(view.root, 'Redirect').length, 0);
  assert.equal(view.root.findAll((node) => node.type === 'View' && node.props['aria-busy'] === true).length, 1);
  view.unmount();
});

test('the header, sync line, Sync now and the v1 import row', async () => {
  const {AccountSettingsScreen, syncNow, importV1Again, showSnackbar} = loadScreen({status: {state: 'error', failure: 'offline', sections: [], lastSyncedAt: null, pending: 1}});
  const view = render(React.createElement(AccountSettingsScreen));
  const lines = texts(view.root);
  for (const line of ['Account', 'Ada Lovelace', 'ada@example.com', 'Waiting for a connection to sync', `Import data from ${APP_NAME} 1.x`, `Copies your watchlist, lists, diary and history from the older ${APP_NAME} app on this account. Items already here are kept.`]) {
    assert.ok(lines.includes(line), line);
  }
  act(() => pressables(view.root, 'Sync now')[0].props.onPress({}));
  assert.equal(syncNow.calls.length, 1);
  await act(async () => {
    pressables(view.root, `Import data from ${APP_NAME} 1.x`)[0].props.onPress({});
  });
  assert.equal(importV1Again.calls.length, 1);
  assert.deepEqual(showSnackbar.calls, [[{message: `Imported your data from ${APP_NAME} 1.x.`}]]);
  view.unmount();
});

test('sign out always confirms, then says Signed out', async () => {
  const {AccountSettingsScreen, confirm, signOut, showSnackbar} = loadScreen();
  const view = render(React.createElement(AccountSettingsScreen));
  act(() => pressables(view.root, 'Sign out')[0].props.onPress({}));
  assert.equal(signOut.calls.length, 0);
  const [[options]] = confirm.calls;
  assert.equal(options.title, 'Sign out?');
  assert.equal(options.message, `Your watchlist, diary, lists and settings stay saved to your ${APP_NAME} account and come back when you sign in again. They will be removed from this device.`);
  assert.equal(options.confirmLabel, 'Sign out');
  assert.equal(options.cancelLabel, 'Cancel');
  await act(async () => {
    options.onConfirm();
  });
  assert.equal(signOut.calls.length, 1);
  assert.deepEqual(showSnackbar.calls, [[{message: 'Signed out'}]]);
  view.unmount();
});

test('a cancelled reauthentication keeps the delete dialog open and changes nothing', async () => {
  const pending = deferred();
  const {kit, AccountSettingsScreen, deleteAccount, showSnackbar} = loadScreen({deleteResult: pending});
  const view = render(React.createElement(AccountSettingsScreen));
  assert.equal(modal(view.root).props.visible, false);
  act(() => pressables(view.root, 'Delete account')[0].props.onPress({}));
  assert.equal(modal(view.root).props.visible, true);
  const dialog = texts(modal(view.root));
  assert.ok(dialog.includes('Delete your account?'));
  assert.ok(dialog.includes(`This permanently deletes your ${APP_NAME} account and the watchlist, diary, lists, history and settings saved to it, on our servers and on this device.`));
  assert.ok(dialog.includes(`If you have ${APP_NAME} Plus, deleting your account does not cancel it. Cancel your subscription first.`));
  act(() => pressables(modal(view.root), 'Delete account').at(-1).props.onPress({}));
  assert.equal(deleteAccount.calls.length, 1);
  const busy = pressables(modal(view.root), 'Deleting…').at(-1);
  assert.equal(busy.props['aria-busy'], true);
  await act(async () => {
    pending.resolve('cancelled');
    await pending.promise;
  });
  assert.equal(modal(view.root).props.visible, true);
  assert.equal(sheetOpen(view.root), true);
  assert.equal(showSnackbar.calls.length, 0);
  assert.equal(kit.router.push.calls.length + kit.router.replace.calls.length, 0);
  view.unmount();
});

test('while the browser confirms it is you, the delete dialog says so and its Cancel stops the confirmation', async () => {
  const pending = deferred();
  const confirming = {current: false};
  const {AccountSettingsScreen, cancelBrowserConfirmation, showSnackbar} = loadScreen({deleteResult: pending, confirming});
  const view = render(React.createElement(AccountSettingsScreen));
  act(() => pressables(view.root, 'Delete account')[0].props.onPress({}));
  confirming.current = true;
  act(() => pressables(modal(view.root), 'Delete account').at(-1).props.onPress({}));
  assert.equal(pressables(modal(view.root), 'Continue in your browser…').length, 1);
  const cancel = pressables(modal(view.root), 'Cancel').at(-1);
  assert.equal(cancel.props.disabled, false);
  act(() => cancel.props.onPress({}));
  assert.equal(cancelBrowserConfirmation.calls.length, 1);
  assert.equal(sheetOpen(view.root), true);
  confirming.current = false;
  await act(async () => {
    pending.resolve('cancelled');
    await pending.promise;
  });
  assert.equal(sheetOpen(view.root), true);
  assert.equal(showSnackbar.calls.length, 0);
  view.unmount();
});

test('deletion reports success or failure and closes the dialog', async () => {
  for (const [result, message] of [['deleted', {message: 'Your account was deleted.'}], ['failed', {message: "Couldn't delete your account. Try again.", tone: 'error'}], ['incomplete', {message: "Couldn't delete your account. Try again.", tone: 'error'}]]) {
    const pending = deferred();
    const {AccountSettingsScreen, showSnackbar} = loadScreen({deleteResult: pending});
    const view = render(React.createElement(AccountSettingsScreen));
    act(() => pressables(view.root, 'Delete account')[0].props.onPress({}));
    act(() => pressables(modal(view.root), 'Delete account').at(-1).props.onPress({}));
    await act(async () => {
      pending.resolve(result);
      await pending.promise;
    });
    try {
      assert.deepEqual(showSnackbar.calls, [[message]], result);
      assert.equal(sheetOpen(view.root), false);
    } finally {
      view.unmount();
    }
  }
});

test('an interrupted deletion offers Finish deleting account', async () => {
  for (const options of [{status: {state: 'deleted'}}, {incomplete: true}]) {
    const {AccountSettingsScreen, finishAccountDeletion, showSnackbar} = loadScreen({...options, finishResult: 'incomplete'});
    const view = render(React.createElement(AccountSettingsScreen));
    assert.equal(pressables(view.root, 'Delete account').length, 1);
    await act(async () => {
      pressables(view.root, 'Finish deleting account')[0].props.onPress({});
    });
    assert.equal(finishAccountDeletion.calls.length, 1);
    assert.deepEqual(showSnackbar.calls, [[{message: "Couldn't delete your account. Try again.", tone: 'error'}]]);
    view.unmount();
  }
});

test('a reauthentication that fails says the deletion failed, while a cancel stays quiet, and neither deletes anything', async () => {
  for (const [outcome, snackbars, open] of [['failed', [[{message: "Couldn't delete your account. Try again.", tone: 'error'}]], false], ['cancelled', [], true]]) {
    const {kit, AccountSettingsScreen, showSnackbar, sync, firebaseAuth} = loadScreenWithDeletion(outcome);
    const view = render(React.createElement(AccountSettingsScreen));
    try {
      act(() => pressables(view.root, 'Delete account')[0].props.onPress({}));
      await act(async () => {
        pressables(modal(view.root), 'Delete account').at(-1).props.onPress({});
        await new Promise((resolve) => setImmediate(resolve));
      });
      assert.equal(firebaseAuth.reauthenticateWithOutcome.calls.length, 1, outcome);
      assert.deepEqual(showSnackbar.calls, snackbars, outcome);
      assert.equal(sheetOpen(view.root), open, outcome);
      assert.equal(sync.pauseSync.calls.length + sync.deleteRemoteAccountData.calls.length + sync.clearLocalAccountData.calls.length, 0, outcome);
      assert.equal(firebaseAuth.auth.deleteUser.calls.length, 0, outcome);
      assert.equal(kit.router.push.calls.length + kit.router.replace.calls.length, 0, outcome);
    } finally {
      view.unmount();
    }
  }
});
