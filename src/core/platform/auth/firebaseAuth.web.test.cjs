const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {REDIRECT_FLAG, REDIRECT_REAUTH, STORED_SESSION, called, drain, firebaseUser, loadWebAuth, settled} = require('./testing/webAuth.cjs');

afterEach(() => {
  delete globalThis.window;
});

test('without a stored session the web session is ready and signed out before the SDK loads', () => {
  const {sdk, auth, idle} = loadWebAuth();
  auth.start();
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.equal(sdk.calls.length, 0);
  assert.equal(idle.length, 0);
});

test('without a Firebase config accounts are unavailable and the SDK never loads', async () => {
  const {sdk, auth, idle} = loadWebAuth({apiKey: null, localStorage: STORED_SESSION});
  auth.start();
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: false, account: null, error: null});
  assert.equal(idle.length, 0);
  await drain();
  assert.equal(sdk.calls.length, 0);
});

test('a stored session keeps the session unready until the SDK loads after first render', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth, idle, app} = loadWebAuth({localStorage: STORED_SESSION, currentUser: user});
  auth.start();
  assert.equal(auth.getSession().ready, false);
  assert.equal(sdk.calls.length, 0);
  assert.equal(idle.length, 1);
  idle[0]();
  await drain();
  const [, initializedApp, deps] = sdk.calls.find(([name]) => name === 'initializeAuth');
  assert.equal(initializedApp, app);
  assert.deepEqual(deps, {persistence: sdk.browserLocalPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver});
  assert.equal(auth.getSession().ready, true);
  assert.equal(auth.getSession().account.uid, 'alice');
});

test('sign-in uses a popup first and reports a new account', async () => {
  const {sdk, auth, signIns} = loadWebAuth({newUser: true});
  auth.start();
  const signingIn = auth.signIn();
  await drain();
  assert.equal(called(sdk, 'signInWithRedirect'), false);
  assert.equal(called(sdk, 'signInWithPopup'), true);
  assert.equal(await settled(signingIn), true);
  assert.deepEqual(signIns, [{uid: 'alice', newUser: true}]);
  assert.equal(auth.getSession().account.email, 'alice@example.com');
  assert.equal(auth.getSession().signingIn, false);
  assert.deepEqual(sdk.calls.find(([name]) => name === 'setCustomParameters')[1], {prompt: 'select_account'});
});

test('a blocked popup falls back to a redirect behind the session flag', async () => {
  for (const code of ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request']) {
    const {sdk, auth, window} = loadWebAuth({popupError: code});
    auth.start();
    void auth.signIn();
    await drain();
    assert.equal(window.sessionStorage.getItem(REDIRECT_FLAG), '1', code);
    assert.equal(window.sessionStorage.getItem(REDIRECT_REAUTH), null, code);
    assert.equal(called(sdk, 'signInWithRedirect'), true, code);
  }
});

test('closing the popup is silent while other failures leave an error for the snackbar', async () => {
  const closed = loadWebAuth({popupError: 'auth/popup-closed-by-user'});
  closed.auth.start();
  const closing = closed.auth.signIn();
  await drain();
  assert.equal(called(closed.sdk, 'signInWithRedirect'), false);
  assert.equal(await settled(closing), false);
  assert.equal(closed.auth.getSession().error, null);
  const failed = loadWebAuth({popupError: 'auth/network-request-failed'});
  failed.auth.start();
  assert.equal(await settled(failed.auth.signIn()), false);
  assert.equal(called(failed.sdk, 'signInWithRedirect'), false);
  assert.equal(failed.auth.getSession().error, 'auth/network-request-failed');
  assert.equal(failed.auth.getSession().available, true);
  assert.deepEqual(failed.reports.at(-1), ['auth.sign_in', 'network', 'network_request_failed']);
});

test('a redirect that cannot start leaves an error, clears the flag and keeps accounts available', async () => {
  const {auth, window} = loadWebAuth({popupError: 'auth/popup-blocked', redirectError: 'auth/network-request-failed'});
  auth.start();
  assert.equal(await settled(auth.signIn()), false);
  assert.equal(window.sessionStorage.getItem(REDIRECT_FLAG), null);
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: 'auth/network-request-failed'});
});

test('a failed SDK load keeps accounts available and the next sign-in loads it again', async () => {
  for (const failure of [{sdkFailures: 1}, {appFailures: 1}]) {
    const label = Object.keys(failure)[0];
    const {sdk, auth, reports, signIns} = loadWebAuth(failure);
    auth.start();
    assert.equal(await settled(auth.signIn()), false, label);
    assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: 'sign-in unavailable'}, label);
    assert.equal(reports.some(([operation]) => operation === 'auth.initialize'), true, label);
    assert.equal(called(sdk, 'signInWithPopup'), false, label);
    assert.equal(await settled(auth.signIn()), true, label);
    assert.equal(auth.getSession().account.uid, 'alice', label);
    assert.equal(auth.getSession().error, null, label);
    assert.deepEqual(signIns, [{uid: 'alice', newUser: false}], label);
  }
});

test('a stored session whose SDK fails to load ends ready and signed out, and signing in restores it without a popup', async () => {
  const {sdk, auth, idle, signIns} = loadWebAuth({localStorage: STORED_SESSION, currentUser: firebaseUser('alice'), sdkFailures: 1});
  auth.start();
  idle[0]();
  await drain();
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.equal(await settled(auth.signIn()), true);
  assert.equal(auth.getSession().account.uid, 'alice');
  assert.equal(auth.getSession().signingIn, false);
  assert.equal(called(sdk, 'signInWithPopup'), false);
  assert.deepEqual(signIns, []);
});

test('signing in again while signed in still asks Google for the account', async () => {
  const {sdk, auth, idle, signIns} = loadWebAuth({localStorage: STORED_SESSION, currentUser: firebaseUser('alice')});
  auth.start();
  idle[0]();
  await drain();
  assert.equal(auth.getSession().account.uid, 'alice');
  assert.equal(await settled(auth.signIn()), true);
  assert.equal(called(sdk, 'signInWithPopup'), true);
  assert.deepEqual(signIns, [{uid: 'alice', newUser: false}]);
});

test('the redirect result is read only when the flag is set, then the flag is cleared', async () => {
  const user = firebaseUser('bob');
  const returning = loadWebAuth({
    sessionStorage: {[REDIRECT_FLAG]: '1'},
    redirectResult: {user, operationType: 'signIn', additionalUserInfo: {isNewUser: false}},
  });
  returning.auth.start();
  assert.equal(returning.auth.getSession().signingIn, true);
  await drain();
  assert.equal(returning.sdk.calls.filter(([name]) => name === 'getRedirectResult').length, 1);
  assert.equal(returning.window.sessionStorage.getItem(REDIRECT_FLAG), null);
  assert.deepEqual(returning.signIns, [{uid: 'bob', newUser: false}]);
  assert.equal(returning.auth.getSession().signingIn, false);
  const plain = loadWebAuth({localStorage: STORED_SESSION, currentUser: user});
  plain.auth.start();
  plain.idle[0]();
  await drain();
  assert.equal(called(plain.sdk, 'getRedirectResult'), false);
});

test('a failed redirect return leaves a sign-in error while accounts stay available', async () => {
  const rejected = loadWebAuth({sessionStorage: {[REDIRECT_FLAG]: '1'}, redirectResultError: 'auth/network-request-failed'});
  rejected.auth.start();
  await drain();
  assert.deepEqual(rejected.auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: 'auth/network-request-failed'});
  assert.equal(rejected.window.sessionStorage.getItem(REDIRECT_FLAG), null);
  assert.deepEqual(rejected.reports.at(-1), ['auth.sign_in', 'network', 'network_request_failed']);
  const unloaded = loadWebAuth({sessionStorage: {[REDIRECT_FLAG]: '1'}, sdkFailures: 1});
  unloaded.auth.start();
  await drain();
  assert.deepEqual(unloaded.auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: 'sign-in unavailable'});
  assert.equal(unloaded.window.sessionStorage.getItem(REDIRECT_FLAG), null);
  assert.equal(await settled(unloaded.auth.signIn()), true);
  assert.equal(unloaded.auth.getSession().account.uid, 'alice');
});

test('a failed reauthentication redirect is reported without claiming a sign-in failure', async () => {
  const {auth, window, reports} = loadWebAuth({
    currentUser: firebaseUser('alice'),
    localStorage: STORED_SESSION,
    sessionStorage: {[REDIRECT_FLAG]: '1', [REDIRECT_REAUTH]: '1'},
    redirectResultError: 'auth/network-request-failed',
  });
  auth.start();
  await drain();
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: {uid: 'alice', name: 'User alice', email: 'alice@example.com', photoUrl: null}, error: null});
  assert.equal(window.sessionStorage.getItem(REDIRECT_FLAG), null);
  assert.equal(window.sessionStorage.getItem(REDIRECT_REAUTH), null);
  assert.deepEqual(reports.at(-1), ['auth.reauthenticate', 'network', 'network_request_failed']);
});

test('reauthentication uses a popup, rejects another account and falls back to a redirect', async () => {
  const user = firebaseUser('alice');
  const popup = loadWebAuth({currentUser: user, localStorage: STORED_SESSION});
  popup.auth.start();
  assert.equal(await settled(popup.auth.reauthenticate()), true);
  assert.equal(called(popup.sdk, 'reauthenticateWithRedirect'), false);
  const mismatch = loadWebAuth({currentUser: user, reauthUid: 'mallory', localStorage: STORED_SESSION});
  mismatch.auth.start();
  assert.equal(await settled(mismatch.auth.reauthenticate()), false);
  const blocked = loadWebAuth({currentUser: user, reauthError: 'auth/popup-blocked', localStorage: STORED_SESSION});
  blocked.auth.start();
  void blocked.auth.reauthenticate();
  await drain();
  assert.equal(blocked.window.sessionStorage.getItem(REDIRECT_FLAG), '1');
  assert.equal(blocked.window.sessionStorage.getItem(REDIRECT_REAUTH), '1');
  assert.equal(called(blocked.sdk, 'reauthenticateWithRedirect'), true);
});

test('reauthentication tells a cancel from a failure', async () => {
  const user = firebaseUser('alice');
  const cases = [
    [{}, 'ok'],
    [{reauthUid: 'mallory'}, 'cancelled'],
    [{reauthError: 'auth/popup-closed-by-user'}, 'cancelled'],
    [{reauthError: 'auth/network-request-failed'}, 'failed'],
    [{reauthError: 'auth/internal-error'}, 'failed'],
    [{reauthError: 'auth/popup-blocked', redirectError: 'auth/network-request-failed'}, 'failed'],
    [{sdkFailures: 1}, 'failed'],
  ];
  for (const [options, expected] of cases) {
    const label = JSON.stringify(options);
    const {module, auth, window} = loadWebAuth({currentUser: user, localStorage: STORED_SESSION, ...options});
    auth.start();
    assert.equal(await settled(module.reauthenticateWithOutcome()), expected, label);
    assert.equal(window.sessionStorage.getItem(REDIRECT_FLAG), null, label);
    assert.equal(auth.getSession().available, true, label);
  }
  const signedOut = loadWebAuth();
  signedOut.auth.start();
  assert.equal(await settled(signedOut.module.reauthenticateWithOutcome()), 'failed');
});

test('a reauthentication redirect completes the next reauthenticate call without another prompt', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth} = loadWebAuth({
    currentUser: user,
    sessionStorage: {[REDIRECT_FLAG]: '1', [REDIRECT_REAUTH]: '1'},
    redirectResult: {user, operationType: 'reauthenticate'},
  });
  auth.start();
  await drain();
  assert.equal(auth.getSession().error, null);
  assert.equal(await settled(auth.reauthenticate()), true);
  assert.equal(called(sdk, 'reauthenticateWithPopup'), false);
  assert.equal(await settled(auth.reauthenticate()), true);
  assert.equal(sdk.calls.filter(([name]) => name === 'reauthenticateWithPopup').length, 1);
});

test('deleteUser never reauthenticates and maps a stale login to requires-recent-login', async () => {
  const user = firebaseUser('alice');
  const stale = loadWebAuth({currentUser: user, deleteError: 'auth/requires-recent-login', localStorage: STORED_SESSION});
  stale.auth.start();
  assert.equal(await settled(stale.auth.deleteUser()), 'requires-recent-login');
  assert.equal(stale.sdk.calls.some(([name]) => name.startsWith('reauthenticate')), false);
  const fresh = loadWebAuth({currentUser: user, localStorage: STORED_SESSION});
  fresh.auth.start();
  assert.equal(await settled(fresh.auth.deleteUser()), 'deleted');
  assert.equal(fresh.auth.getSession().account, null);
});

test('tokens come from the loaded SDK, sign-out signs the SDK out and the emulator is only used when configured', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth} = loadWebAuth({currentUser: user, emulator: 'http://127.0.0.1:9106', localStorage: STORED_SESSION});
  auth.start();
  assert.equal(await settled(auth.getIdToken(true)), 'token:alice:true');
  assert.deepEqual(sdk.calls.find(([name]) => name === 'connectAuthEmulator'), ['connectAuthEmulator', 'http://127.0.0.1:9106']);
  await settled(auth.signOut());
  assert.equal(auth.getSession().account, null);
  assert.equal(await settled(auth.getIdToken()), null);
});

test('the auth domain is same-origin only on the proxied hosts and the emulator URL must be loopback', () => {
  const web = loadTs('src/core/platform/firebase/webApp.web.ts');
  assert.equal(web.firebaseAuthDomain('yify.expo.app'), 'yify.expo.app');
  assert.equal(web.firebaseAuthDomain('yify--v2.expo.app'), 'yify--v2.expo.app');
  assert.equal(web.firebaseAuthDomain('yify--pr-12.expo.app'), 'yify-2da67.firebaseapp.com');
  assert.equal(web.firebaseAuthDomain('localhost:8806'), 'yify-2da67.firebaseapp.com');
  assert.equal(web.firebaseAuthDomain(null), 'yify-2da67.firebaseapp.com');
  assert.equal(web.firebaseWebConfig('yify--v2.expo.app').authDomain, 'yify--v2.expo.app');
  assert.equal(web.firebaseAuthEmulatorUrl('http://127.0.0.1:9106'), 'http://127.0.0.1:9106');
  assert.equal(web.firebaseAuthEmulatorUrl('http://localhost:9106'), 'http://localhost:9106');
  assert.equal(web.firebaseAuthEmulatorUrl('https://evil.example.com'), null);
  assert.equal(web.firebaseAuthEmulatorUrl('http://10.0.2.2:9106'), null);
  assert.equal(web.firebaseAuthEmulatorUrl(undefined), null);
  const native = loadTs('src/core/platform/firebase/webApp.ts');
  assert.equal(native.firebaseAuthEmulatorUrl(), null);
  assert.equal(native.firebaseApiKey(), null);
});
