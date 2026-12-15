const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const API_KEY = 'test-api-key';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function firebaseUser(uid, extra = {}) {
  return {uid, displayName: `User ${uid}`, email: `${uid}@example.com`, photoURL: null, ...extra};
}

function fakeAuthSdk(options = {}) {
  const calls = [];
  const listeners = [];
  const auth = {currentUser: options.currentUser ?? null};
  const errorWith = (code) => Object.assign(new Error(code), {code});
  const sdk = {
    calls,
    auth,
    browserLocalPersistence: {type: 'LOCAL'},
    browserPopupRedirectResolver: {type: 'RESOLVER'},
    initializeAuth: (app, deps) => {
      calls.push(['initializeAuth', app, deps]);
      return auth;
    },
    getAuth: () => auth,
    connectAuthEmulator: (instance, url) => calls.push(['connectAuthEmulator', url]),
    onAuthStateChanged: (instance, listener) => {
      listeners.push(listener);
      listener(auth.currentUser);
      return () => undefined;
    },
    emit: (user) => {
      auth.currentUser = user;
      for (const listener of listeners) listener(user);
    },
    GoogleAuthProvider: class {
      setCustomParameters(params) {
        calls.push(['setCustomParameters', params]);
      }
    },
    getAdditionalUserInfo: (credential) => credential.additionalUserInfo ?? null,
    signInWithPopup: async () => {
      calls.push(['signInWithPopup']);
      if (options.popupError) throw errorWith(options.popupError);
      const user = firebaseUser(options.signInUid ?? 'alice');
      sdk.emit(user);
      return {user, operationType: 'signIn', additionalUserInfo: {isNewUser: options.newUser === true}};
    },
    signInWithRedirect: async () => {
      calls.push(['signInWithRedirect']);
      return new Promise(() => undefined);
    },
    getRedirectResult: async () => {
      calls.push(['getRedirectResult']);
      return options.redirectResult ?? null;
    },
    reauthenticateWithPopup: async (user) => {
      calls.push(['reauthenticateWithPopup', user.uid]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
    },
    reauthenticateWithRedirect: async (user) => {
      calls.push(['reauthenticateWithRedirect', user.uid]);
      return new Promise(() => undefined);
    },
    deleteUser: async (user) => {
      calls.push(['deleteUser', user.uid]);
      if (options.deleteError) throw errorWith(options.deleteError);
      sdk.emit(null);
    },
    getIdToken: async (user, force) => `token:${user.uid}:${force}`,
    signOut: async () => {
      calls.push(['signOut']);
      sdk.emit(null);
    },
  };
  auth.authStateReady = async () => undefined;
  return sdk;
}

function setup(options = {}) {
  const sdk = fakeAuthSdk(options);
  const idle = [];
  const reports = [];
  globalThis.window = {
    location: {host: options.host ?? 'yify--v2.expo.app'},
    localStorage: memoryStorage(options.localStorage),
    sessionStorage: memoryStorage(options.sessionStorage),
    requestIdleCallback: (work) => idle.push(work),
  };
  const app = {name: '[DEFAULT]'};
  const adapter = loadTs('src/core/platform/auth/firebaseAuth.web.ts', {
    'firebase/auth': sdk,
    '@/core/platform/firebase/webApp': {
      firebaseApiKey: () => API_KEY,
      firebaseAuthEmulatorUrl: () => options.emulator ?? null,
      loadFirebaseApp: async () => app,
    },
    '@/core/platform/telemetry/operations': {reportOperation: (operation, outcome, detail) => reports.push([operation, outcome, detail?.attributes?.error_code])},
  });
  const signIns = [];
  adapter.subscribeSignIns((event) => signIns.push(event));
  return {sdk, adapter, auth: adapter.auth, idle, reports, signIns, app, window: globalThis.window};
}

async function settle() {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

afterEach(() => {
  delete globalThis.window;
});

test('without a stored session the web session is ready and signed out before the SDK loads', () => {
  const {sdk, auth, idle} = setup();
  auth.start();
  assert.deepEqual(auth.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.equal(sdk.calls.length, 0);
  assert.equal(idle.length, 0);
});

test('a stored session keeps the session unready until the SDK loads after first render', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth, idle, app} = setup({localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}, currentUser: user});
  auth.start();
  assert.equal(auth.getSession().ready, false);
  assert.equal(sdk.calls.length, 0);
  assert.equal(idle.length, 1);
  idle[0]();
  await settle();
  const [, initializedApp, deps] = sdk.calls.find(([name]) => name === 'initializeAuth');
  assert.equal(initializedApp, app);
  assert.deepEqual(deps, {persistence: sdk.browserLocalPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver});
  assert.equal(auth.getSession().ready, true);
  assert.equal(auth.getSession().account.uid, 'alice');
});

test('sign-in uses a popup first and reports a new account', async () => {
  const {sdk, auth, signIns} = setup({newUser: true});
  auth.start();
  assert.equal(await auth.signIn(), true);
  assert.deepEqual(signIns, [{uid: 'alice', newUser: true}]);
  assert.equal(auth.getSession().account.email, 'alice@example.com');
  assert.equal(auth.getSession().signingIn, false);
  assert.deepEqual(sdk.calls.find(([name]) => name === 'setCustomParameters')[1], {prompt: 'select_account'});
  assert.equal(sdk.calls.some(([name]) => name === 'signInWithRedirect'), false);
});

test('a blocked popup falls back to a redirect behind the session flag', async () => {
  for (const code of ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request']) {
    const {sdk, auth, window} = setup({popupError: code});
    auth.start();
    void auth.signIn();
    await settle();
    assert.equal(window.sessionStorage.getItem('v2.auth.redirect'), '1', code);
    assert.equal(sdk.calls.some(([name]) => name === 'signInWithRedirect'), true, code);
  }
});

test('closing the popup is silent while other failures leave an error for the snackbar', async () => {
  const closed = setup({popupError: 'auth/popup-closed-by-user'});
  closed.auth.start();
  assert.equal(await closed.auth.signIn(), false);
  assert.equal(closed.auth.getSession().error, null);
  const failed = setup({popupError: 'auth/network-request-failed'});
  failed.auth.start();
  assert.equal(await failed.auth.signIn(), false);
  assert.equal(failed.auth.getSession().error, 'auth/network-request-failed');
  assert.deepEqual(failed.reports.at(-1), ['auth.sign_in', 'network', 'network_request_failed']);
});

test('the redirect result is read only when the flag is set, then the flag is cleared', async () => {
  const user = firebaseUser('bob');
  const returning = setup({
    sessionStorage: {'v2.auth.redirect': '1'},
    redirectResult: {user, operationType: 'signIn', additionalUserInfo: {isNewUser: false}},
  });
  returning.auth.start();
  assert.equal(returning.auth.getSession().signingIn, true);
  await settle();
  assert.equal(returning.sdk.calls.filter(([name]) => name === 'getRedirectResult').length, 1);
  assert.equal(returning.window.sessionStorage.getItem('v2.auth.redirect'), null);
  assert.deepEqual(returning.signIns, [{uid: 'bob', newUser: false}]);
  assert.equal(returning.auth.getSession().signingIn, false);
  const plain = setup({localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}, currentUser: user});
  plain.auth.start();
  plain.idle[0]();
  await settle();
  assert.equal(plain.sdk.calls.some(([name]) => name === 'getRedirectResult'), false);
});

test('reauthentication uses a popup, rejects another account and falls back to a redirect', async () => {
  const user = firebaseUser('alice');
  const popup = setup({currentUser: user, localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  popup.auth.start();
  assert.equal(await popup.auth.reauthenticate(), true);
  const mismatch = setup({currentUser: user, reauthUid: 'mallory', localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  mismatch.auth.start();
  assert.equal(await mismatch.auth.reauthenticate(), false);
  const blocked = setup({currentUser: user, reauthError: 'auth/popup-blocked', localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  blocked.auth.start();
  void blocked.auth.reauthenticate();
  await settle();
  assert.equal(blocked.window.sessionStorage.getItem('v2.auth.redirect'), '1');
  assert.equal(blocked.sdk.calls.some(([name]) => name === 'reauthenticateWithRedirect'), true);
});

test('a reauthentication redirect completes the next reauthenticate call without another prompt', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth} = setup({
    currentUser: user,
    sessionStorage: {'v2.auth.redirect': '1'},
    redirectResult: {user, operationType: 'reauthenticate'},
  });
  auth.start();
  await settle();
  assert.equal(await auth.reauthenticate(), true);
  assert.equal(sdk.calls.some(([name]) => name === 'reauthenticateWithPopup'), false);
  assert.equal(await auth.reauthenticate(), true);
  assert.equal(sdk.calls.filter(([name]) => name === 'reauthenticateWithPopup').length, 1);
});

test('deleteUser never reauthenticates and maps a stale login to requires-recent-login', async () => {
  const user = firebaseUser('alice');
  const stale = setup({currentUser: user, deleteError: 'auth/requires-recent-login', localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  stale.auth.start();
  assert.equal(await stale.auth.deleteUser(), 'requires-recent-login');
  assert.equal(stale.sdk.calls.some(([name]) => name.startsWith('reauthenticate')), false);
  const fresh = setup({currentUser: user, localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  fresh.auth.start();
  assert.equal(await fresh.auth.deleteUser(), 'deleted');
  assert.equal(fresh.auth.getSession().account, null);
});

test('tokens come from the loaded SDK, sign-out signs the SDK out and the emulator is only used when configured', async () => {
  const user = firebaseUser('alice');
  const {sdk, auth} = setup({currentUser: user, emulator: 'http://127.0.0.1:9106', localStorage: {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'}});
  auth.start();
  assert.equal(await auth.getIdToken(true), 'token:alice:true');
  assert.deepEqual(sdk.calls.find(([name]) => name === 'connectAuthEmulator'), ['connectAuthEmulator', 'http://127.0.0.1:9106']);
  await auth.signOut();
  assert.equal(auth.getSession().account, null);
  assert.equal(await auth.getIdToken(), null);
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
