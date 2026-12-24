import {loadTs} from '../../../../../tests/helpers/loadTs.mts';

export const API_KEY = 'test-api-key';
export const STORED_SESSION = {[`firebase:authUser:${API_KEY}:[DEFAULT]`]: '{}'};
export const REDIRECT_FLAG = 'v2.auth.redirect';
export const REDIRECT_REAUTH = 'v2.auth.redirect.reauth';

interface FirebaseUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  [field: string]: unknown;
}

interface Credential {
  user: FirebaseUser;
  operationType?: string;
  additionalUserInfo?: {isNewUser: boolean};
}

export interface FakeAuthOptions {
  currentUser?: FirebaseUser | null;
  credentialError?: string;
  signInUid?: string;
  newUser?: boolean;
  reauthError?: string;
  reauthUid?: string;
  popupError?: string;
  redirectError?: string;
  redirectResultError?: string;
  redirectResult?: Credential | null;
  deleteError?: string;
}

export interface WebAuthOptions extends FakeAuthOptions {
  desktop?: unknown;
  appFailures?: number;
  sdkFailures?: number;
  host?: string;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  apiKey?: string | null;
  emulator?: string | null;
}

type Call = [string, ...unknown[]];

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key) : null),
    setItem: (key: string, value: unknown) => data.set(key, String(value)),
    removeItem: (key: string) => data.delete(key),
  };
}

export function firebaseUser(uid: string, extra: Record<string, unknown> = {}): FirebaseUser {
  return {uid, displayName: `User ${uid}`, email: `${uid}@example.com`, photoURL: null, ...extra};
}

function errorWith(code: string): Error & {code: string} {
  return Object.assign(new Error(code), {code});
}

function fakeAuthSdk(options: FakeAuthOptions = {}) {
  const calls: Call[] = [];
  const listeners: ((user: FirebaseUser | null) => void)[] = [];
  const auth: {currentUser: FirebaseUser | null; authStateReady?: () => Promise<undefined>} = {currentUser: options.currentUser ?? null};
  const sdk = {
    calls,
    auth,
    browserLocalPersistence: {type: 'LOCAL'},
    browserPopupRedirectResolver: {type: 'RESOLVER'},
    initializeAuth: (app: unknown, deps: unknown) => {
      calls.push(['initializeAuth', app, deps]);
      return auth;
    },
    getAuth: () => auth,
    connectAuthEmulator: (instance: unknown, url: string) => calls.push(['connectAuthEmulator', url]),
    onAuthStateChanged: (instance: unknown, listener: (user: FirebaseUser | null) => void) => {
      listeners.push(listener);
      listener(auth.currentUser);
      return () => undefined;
    },
    emit: (user: FirebaseUser | null) => {
      auth.currentUser = user;
      for (const listener of listeners) listener(user);
    },
    GoogleAuthProvider: class {
      static credential(idToken: string, accessToken: string) {
        calls.push(['GoogleAuthProvider.credential', idToken, accessToken]);
        return {providerId: 'google.com', signInMethod: 'google.com', idToken};
      }
      setCustomParameters(params: unknown) {
        calls.push(['setCustomParameters', params]);
      }
    },
    signInWithCredential: async (instance: unknown, credential: unknown) => {
      calls.push(['signInWithCredential', credential]);
      if (options.credentialError) throw errorWith(options.credentialError);
      const user = firebaseUser(options.signInUid ?? 'alice');
      sdk.emit(user);
      return {user, operationType: 'signIn', additionalUserInfo: {isNewUser: options.newUser === true}};
    },
    reauthenticateWithCredential: async (user: FirebaseUser, credential: unknown) => {
      calls.push(['reauthenticateWithCredential', user.uid, credential]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
    },
    getAdditionalUserInfo: (credential: Credential) => credential.additionalUserInfo ?? null,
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
    reauthenticateWithPopup: async (user: FirebaseUser) => {
      calls.push(['reauthenticateWithPopup', user.uid]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
    },
    reauthenticateWithRedirect: async (user: FirebaseUser) => {
      calls.push(['reauthenticateWithRedirect', user.uid]);
      if (options.redirectError) throw errorWith(options.redirectError);
      return new Promise(() => undefined);
    },
    deleteUser: async (user: FirebaseUser) => {
      calls.push(['deleteUser', user.uid]);
      if (options.deleteError) throw errorWith(options.deleteError);
      sdk.emit(null);
    },
    getIdToken: async (user: FirebaseUser, force: boolean) => `token:${user.uid}:${force}`,
    signOut: async () => {
      calls.push(['signOut']);
      sdk.emit(null);
    },
  };
  auth.authStateReady = async () => undefined;
  return sdk;
}

export type FakeAuthSdk = ReturnType<typeof fakeAuthSdk>;

type DesktopResult = unknown;

export function desktopBridge(results: (DesktopResult | (() => Promise<DesktopResult>))[] = [], {signIn = true}: {signIn?: boolean} = {}) {
  const calls: Call[] = [];
  const queue = [...results];
  const bridge: {
    isDesktop: boolean;
    platform: string;
    apiOrigin: string;
    signInWithGoogle?: (...args: unknown[]) => Promise<DesktopResult>;
    cancelGoogleSignIn?: (...args: unknown[]) => number;
  } = {isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'};
  if (signIn) {
    bridge.signInWithGoogle = (...args) => {
      calls.push(['signInWithGoogle', args.length]);
      const next = queue.length > 0 ? queue.shift() : {status: 'cancelled'};
      return typeof next === 'function' ? (next as () => Promise<DesktopResult>)() : Promise.resolve(next);
    };
    bridge.cancelGoogleSignIn = (...args) => calls.push(['cancelGoogleSignIn', args.length]);
  }
  return {bridge, calls};
}

export function loadWebAuth(options: WebAuthOptions = {}) {
  const sdk = fakeAuthSdk(options);
  const scope = globalThis as {yifyDesktop?: unknown; window?: unknown};
  if (options.desktop === undefined) delete scope.yifyDesktop;
  else scope.yifyDesktop = options.desktop;
  const idle: (() => void)[] = [];
  const reports: unknown[][] = [];
  const failures = {app: options.appFailures ?? 0, sdk: options.sdkFailures ?? 0};
  const window = {
    location: {host: options.host ?? 'yify--v2.expo.app'},
    localStorage: memoryStorage(options.localStorage),
    sessionStorage: memoryStorage(options.sessionStorage),
    requestIdleCallback: (work: () => void) => idle.push(work),
  };
  scope.window = window;
  const app = {name: '[DEFAULT]'};
  const module = loadTs<typeof import('@/core/platform/auth/firebaseAuth.web')>('src/core/platform/auth/firebaseAuth.web.ts', {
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
    '@/core/platform/telemetry/operations': {reportOperation: (operation: string, outcome: string, detail?: {attributes?: {error_code?: string}}) => reports.push([operation, outcome, detail?.attributes?.error_code])},
  });
  const signIns: unknown[] = [];
  module.subscribeSignIns((event) => signIns.push(event));
  return {sdk, module, auth: module.auth, idle, reports, signIns, app, window: scope.window as typeof window};
}

export function called(sdk: FakeAuthSdk, name: string): boolean {
  return sdk.calls.some(([call]) => call === name);
}

export async function drain(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

export async function settled<Value>(promise: Promise<Value>): Promise<Value> {
  const result: {done: boolean; value?: Value; error?: unknown} = {done: false};
  promise.then(
    (value) => Object.assign(result, {done: true, value}),
    (error) => Object.assign(result, {done: true, error}),
  );
  await drain();
  if (!result.done) throw new Error('The call is still pending, so it took a redirect it should not have taken');
  if ('error' in result) throw result.error;
  return result.value as Value;
}
