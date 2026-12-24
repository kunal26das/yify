import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ReauthOutcome, SignInEvent} from '@/core/platform/auth/firebaseAuth';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

interface FirebaseUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

type GoogleResult = {type: 'success'; data: {idToken: string | null}} | {type: 'cancelled'; data: null};

interface GoogleConfig {
  webClientId: string;
  offlineAccess: boolean;
}

interface Credential {
  user: FirebaseUser;
  additionalUserInfo?: {isNewUser: boolean};
}

interface SetupOptions {
  currentUser?: FirebaseUser | null;
  google?: (GoogleResult | Error)[];
  uid?: string;
  newUser?: boolean;
  reauthError?: string;
  reauthUid?: string;
  deleteError?: string;
}

type Call = [string, ...unknown[]];

const STATUS_CODES = {SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED', IN_PROGRESS: 'IN_PROGRESS', PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE'};

function firebaseUser(uid: string): FirebaseUser {
  return {uid, displayName: `User ${uid}`, email: `${uid}@example.com`, photoURL: null};
}

function setup(options: SetupOptions = {}) {
  const calls: Call[] = [];
  const listeners: ((user: FirebaseUser | null) => void)[] = [];
  const auth: {currentUser: FirebaseUser | null} = {currentUser: options.currentUser ?? null};
  const errorWith = (code: string) => Object.assign(new Error(code), {code});
  const emit = (user: FirebaseUser | null) => {
    auth.currentUser = user;
    for (const listener of listeners) listener(user);
  };
  const googleResults: (GoogleResult | Error)[] = [...(options.google ?? [{type: 'success', data: {idToken: 'google-id-token'}}])];
  const firebase = {
    getAuth: () => auth,
    onAuthStateChanged: (instance: unknown, listener: (user: FirebaseUser | null) => void) => {
      listeners.push(listener);
      listener(auth.currentUser);
      return () => undefined;
    },
    GoogleAuthProvider: {credential: (idToken: string) => ({providerId: 'google.com', idToken})},
    getAdditionalUserInfo: (credential: Credential) => credential.additionalUserInfo ?? null,
    signInWithCredential: async (instance: unknown, credential: {idToken: string}) => {
      calls.push(['signInWithCredential', credential.idToken]);
      const user = firebaseUser(options.uid ?? 'alice');
      emit(user);
      return {user, additionalUserInfo: {isNewUser: options.newUser === true}};
    },
    reauthenticateWithCredential: async (user: FirebaseUser, credential: {idToken: string}) => {
      calls.push(['reauthenticateWithCredential', user.uid, credential.idToken]);
      if (options.reauthError) throw errorWith(options.reauthError);
      return {user: firebaseUser(options.reauthUid ?? user.uid)};
    },
    deleteUser: async (user: FirebaseUser) => {
      calls.push(['deleteUser', user.uid]);
      if (options.deleteError) throw errorWith(options.deleteError);
      emit(null);
    },
    getIdToken: async (user: FirebaseUser, force: boolean) => `token:${user.uid}:${force}`,
    signOut: async () => {
      calls.push(['firebaseSignOut']);
      emit(null);
    },
  };
  const GoogleSignin = {
    configure: (config: GoogleConfig) => calls.push(['configure', config]),
    hasPlayServices: async () => true,
    signIn: async () => {
      calls.push(['googleSignIn']);
      const next = googleResults.shift() ?? {type: 'cancelled', data: null};
      if (next instanceof Error) throw next;
      return next;
    },
    signOut: async () => calls.push(['googleSignOut']),
    revokeAccess: async () => calls.push(['revokeAccess']),
  };
  const reports: unknown[][] = [];
  const adapter = loadTs<typeof import('@/core/platform/auth/firebaseAuth')>('src/core/platform/auth/firebaseAuth.ts', {
    '@react-native-firebase/auth': firebase,
    '@react-native-google-signin/google-signin': {GoogleSignin, statusCodes: STATUS_CODES},
    '@/core/platform/telemetry/operations': {reportOperation: (operation: string, outcome: string, detail?: {attributes?: {error_code?: string}}) => reports.push([operation, outcome, detail?.attributes?.error_code])},
  });
  const signIns: SignInEvent[] = [];
  adapter.subscribeSignIns((event) => signIns.push(event));
  return {adapter, auth: adapter.auth, calls, reports, signIns, emit};
}

test('start configures Google Sign-In with the web client id and reports the restored session', () => {
  const {auth, calls} = setup({currentUser: firebaseUser('alice')});
  auth.start();
  const [, config] = calls.find(([name]) => name === 'configure') as ['configure', GoogleConfig];
  assert.match(config.webClientId, /\.apps\.googleusercontent\.com$/);
  assert.equal(config.offlineAccess, false);
  assert.equal(auth.getSession().ready, true);
  assert.equal(auth.getSession().available, true);
  assert.equal(auth.getSession().account!.uid, 'alice');
});

test('an interactive sign-in exchanges the Google id token and reports whether the account is new', async () => {
  const {auth, calls, signIns} = setup({newUser: true});
  auth.start();
  assert.equal(await auth.signIn(), true);
  assert.deepEqual(calls.find(([name]) => name === 'signInWithCredential'), ['signInWithCredential', 'google-id-token']);
  assert.deepEqual(signIns, [{uid: 'alice', newUser: true}]);
  assert.equal(auth.getSession().signingIn, false);
  assert.equal(auth.getSession().account!.email, 'alice@example.com');
});

test('cancelling the account picker is silent and leaves the user signed out', async () => {
  const {auth, signIns, reports} = setup({google: [{type: 'cancelled', data: null}]});
  auth.start();
  assert.equal(await auth.signIn(), false);
  assert.equal(auth.getSession().error, null);
  assert.equal(auth.getSession().account, null);
  assert.deepEqual(signIns, []);
  assert.deepEqual(reports.at(-1), ['auth.sign_in', 'cancelled', 'cancelled']);
});

test('a Google failure surfaces an error code for the snackbar', async () => {
  const failure = Object.assign(new Error('network'), {code: '7'});
  const {auth, reports} = setup({google: [failure]});
  auth.start();
  assert.equal(await auth.signIn(), false);
  assert.equal(auth.getSession().error, '7');
  assert.deepEqual(reports.at(-1), ['auth.sign_in', 'network', 'network_request_failed']);
});

test('reauthenticate is public, uses a fresh Google credential and rejects another account', async () => {
  const same = setup({currentUser: firebaseUser('alice')});
  same.auth.start();
  assert.equal(await same.auth.reauthenticate(), true);
  assert.deepEqual(same.calls.find(([name]) => name === 'reauthenticateWithCredential'), ['reauthenticateWithCredential', 'alice', 'google-id-token']);
  const other = setup({currentUser: firebaseUser('alice'), reauthUid: 'mallory'});
  other.auth.start();
  assert.equal(await other.auth.reauthenticate(), false);
  const cancelled = setup({currentUser: firebaseUser('alice'), google: [{type: 'cancelled', data: null}]});
  cancelled.auth.start();
  assert.equal(await cancelled.auth.reauthenticate(), false);
  assert.equal(cancelled.calls.some(([name]) => name === 'reauthenticateWithCredential'), false);
});

test('reauthentication tells a cancel from a failure', async () => {
  const alice = firebaseUser('alice');
  const cases: [SetupOptions, ReauthOutcome][] = [
    [{}, 'ok'],
    [{google: [{type: 'cancelled', data: null}]}, 'cancelled'],
    [{google: [Object.assign(new Error('cancelled'), {code: 'SIGN_IN_CANCELLED'})]}, 'cancelled'],
    [{reauthUid: 'mallory'}, 'cancelled'],
    [{reauthError: 'auth/user-mismatch'}, 'cancelled'],
    [{google: [Object.assign(new Error('network'), {code: '7'})]}, 'failed'],
    [{google: [{type: 'success', data: {idToken: null}}]}, 'failed'],
    [{reauthError: 'auth/network-request-failed'}, 'failed'],
    [{reauthError: 'auth/internal-error'}, 'failed'],
  ];
  for (const [options, expected] of cases) {
    const {adapter, auth} = setup({currentUser: alice, ...options});
    auth.start();
    assert.equal(await adapter.reauthenticateWithOutcome(), expected, JSON.stringify(options));
  }
  const signedOut = setup();
  signedOut.auth.start();
  assert.equal(await signedOut.adapter.reauthenticateWithOutcome(), 'failed');
});

test('deleteUser does not reauthenticate, and revokes Google access only after a successful delete', async () => {
  const stale = setup({currentUser: firebaseUser('alice'), deleteError: 'auth/requires-recent-login'});
  stale.auth.start();
  assert.equal(await stale.auth.deleteUser(), 'requires-recent-login');
  assert.equal(stale.calls.some(([name]) => name === 'googleSignIn' || name === 'revokeAccess'), false);
  const fresh = setup({currentUser: firebaseUser('alice')});
  fresh.auth.start();
  assert.equal(await fresh.auth.deleteUser(), 'deleted');
  assert.deepEqual(fresh.calls.map(([name]) => name).slice(-3), ['deleteUser', 'revokeAccess', 'googleSignOut']);
  assert.equal(fresh.auth.getSession().account, null);
  const broken = setup({currentUser: firebaseUser('alice'), deleteError: 'auth/internal-error'});
  broken.auth.start();
  assert.equal(await broken.auth.deleteUser(), 'failed');
  const signedOut = setup();
  signedOut.auth.start();
  assert.equal(await signedOut.auth.deleteUser(), 'failed');
});

test('sign-out clears Firebase and Google, and tokens follow the current user', async () => {
  const {auth, calls} = setup({currentUser: firebaseUser('alice')});
  auth.start();
  assert.equal(await auth.getIdToken(), 'token:alice:false');
  await auth.signOut();
  assert.deepEqual(calls.map(([name]) => name).slice(-2), ['firebaseSignOut', 'googleSignOut']);
  assert.equal(auth.getSession().account, null);
  assert.equal(await auth.getIdToken(true), null);
});
