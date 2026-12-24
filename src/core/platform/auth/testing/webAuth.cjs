const {loadTs} = require('../../../../../tests/helpers/loadTs.cjs');

const API_KEY = 'test-api-key';
const STORED_SESSION = {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'};
const REDIRECT_FLAG = 'v2.auth.redirect';
const REDIRECT_REAUTH = 'v2.auth.redirect.reauth';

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

function errorWith(code) {
  return Object.assign(new Error(code), {code});
}

function fakeAuthSdk(options = {}) {
  const calls = [];
  const listeners = [];
  const auth = {currentUser: options.currentUser ?? null};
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
      static credential(idToken, accessToken) {
        calls.push(['GoogleAuthProvider.credential', idToken, accessToken]);
        return {providerId: 'google.com', signInMethod: 'google.com', idToken};
      }
      setCustomParameters(params) {
        calls.push(['setCustomParameters', params]);
      }
    },
    signInWithCredential: async (instance, credential) => {
      calls.push(['signInWithCredential', credential]);
      if (options.credentialError) throw errorWith(options.credentialError);
      const user = firebaseUser(options.signInUid ?? 'alice');
      sdk.emit(user);
      return {user, operationType: 'signIn', additionalUserInfo: {isNewUser: options.newUser === true}};
    },
    reauthenticateWithCredential: async (user, credential) => {
      calls.push(['reauthenticateWithCredential', user.uid, credential]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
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
      if (options.redirectError) throw errorWith(options.redirectError);
      return new Promise(() => undefined);
    },
    getRedirectResult: async () => {
      calls.push(['getRedirectResult']);
      if (options.redirectResultError) throw errorWith(options.redirectResultError);
      return options.redirectResult ?? null;
    },
    reauthenticateWithPopup: async (user) => {
      calls.push(['reauthenticateWithPopup', user.uid]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
    },
    reauthenticateWithRedirect: async (user) => {
      calls.push(['reauthenticateWithRedirect', user.uid]);
      if (options.redirectError) throw errorWith(options.redirectError);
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

function desktopBridge(results = [], {signIn = true} = {}) {
  const calls = [];
  const queue = [...results];
  const bridge = {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'};
  if (signIn) {
    bridge.signInWithGoogle = (...args) => {
      calls.push(['signInWithGoogle', args.length]);
      const next = queue.length > 0 ? queue.shift() : {status: 'cancelled'};
      return typeof next === 'function' ? next() : Promise.resolve(next);
    };
    bridge.cancelGoogleSignIn = (...args) => calls.push(['cancelGoogleSignIn', args.length]);
  }
  return {bridge, calls};
}

function loadWebAuth(options = {}) {
  const sdk = fakeAuthSdk(options);
  if (options.desktop === undefined) delete globalThis.yifyDesktop;
  else globalThis.yifyDesktop = options.desktop;
  const idle = [];
  const reports = [];
  const failures = {app: options.appFailures ?? 0, sdk: options.sdkFailures ?? 0};
  globalThis.window = {
    location: {host: options.host ?? 'yify--v2.expo.app'},
    localStorage: memoryStorage(options.localStorage),
    sessionStorage: memoryStorage(options.sessionStorage),
    requestIdleCallback: (work) => idle.push(work),
  };
  const app = {name: '[DEFAULT]'};
  const module = loadTs('src/core/platform/auth/firebaseAuth.web.ts', {
    get 'firebase/auth'() {
      if (failures.sdk === 0) return sdk;
      failures.sdk -= 1;
      throw new Error('Loading chunk firebase/auth failed');
    },
    '@/core/platform/firebase/webApp': {
      firebaseApiKey: () => (options.apiKey === undefined ? API_KEY : options.apiKey),
      firebaseAuthEmulatorUrl: () => options.emulator ?? null,
      loadFirebaseApp: async () => {
        if (failures.app === 0) return app;
        failures.app -= 1;
        return null;
      },
    },
    '@/core/platform/telemetry/operations': {reportOperation: (operation, outcome, detail) => reports.push([operation, outcome, detail?.attributes?.error_code])},
  });
  const signIns = [];
  module.subscribeSignIns((event) => signIns.push(event));
  return {sdk, module, auth: module.auth, idle, reports, signIns, app, window: globalThis.window};
}

function called(sdk, name) {
  return sdk.calls.some(([call]) => call === name);
}

async function drain() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function settled(promise) {
  const result = {done: false};
  promise.then(
    (value) => Object.assign(result, {done: true, value}),
    (error) => Object.assign(result, {done: true, error}),
  );
  await drain();
  if (!result.done) throw new Error('The call is still pending, so it took a redirect it should not have taken');
  if ('error' in result) throw result.error;
  return result.value;
}

module.exports = {API_KEY, REDIRECT_FLAG, REDIRECT_REAUTH, STORED_SESSION, called, desktopBridge, drain, firebaseUser, loadWebAuth, settled};
