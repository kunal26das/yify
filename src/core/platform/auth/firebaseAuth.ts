import type {User} from '@react-native-firebase/auth';
import {
  deleteUser as removeFirebaseUser,
  getAdditionalUserInfo,
  getAuth,
  getIdToken as readFirebaseIdToken,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithCredential,
  signOut as signOutOfFirebase,
} from '@react-native-firebase/auth';
import {GoogleSignin, statusCodes} from '@react-native-google-signin/google-signin';
import type {Account, AuthSession} from '@/core/domain/account';
import type {OperationOutcome} from '@/core/platform/telemetry/operations';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {authDiagnosticCode, authOutcome, errorCode, isSilentDiagnostic} from './authErrors';
import type {SignInEvent, SignInListener} from './authState';
import {createAuthState} from './authState';
import {createIdTokenReader} from './idToken';

export type {SignInEvent, SignInListener};

export type DeleteUserResult = 'deleted' | 'requires-recent-login' | 'failed';

export type ReauthOutcome = 'ok' | 'cancelled' | 'failed';

export interface AuthAdapter {
  start(): void;
  getSession(): AuthSession;
  subscribe(listener: () => void): () => void;
  signIn(): Promise<boolean>;
  signInOpensBrowser(): boolean;
  cancelSignIn(): void;
  signOut(): Promise<void>;
  reauthenticate(): Promise<boolean>;
  deleteUser(): Promise<DeleteUserResult>;
  getIdToken(forceRefresh?: boolean): Promise<string | null>;
}

const FALLBACK_WEB_CLIENT_ID = '325235052319-09fsjb9phn2s764ja02qgmbdcg88b0in.apps.googleusercontent.com';
const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || FALLBACK_WEB_CLIENT_ID;

const state = createAuthState();
let started = false;
let configured = false;
let signingIn: Promise<boolean> | null = null;

function diagnostic(error: unknown): string {
  return authDiagnosticCode(error, statusCodes);
}

function toAccount(user: User | null): Account | null {
  if (user === null) return null;
  return {uid: user.uid, name: user.displayName, email: user.email, photoUrl: user.photoURL};
}

function report(operation: string, code: string, stage: string, error?: unknown): void {
  reportOperation(operation, authOutcome(code), {error, attributes: {stage, error_code: code}});
}

function succeed(operation: string, stage: string): void {
  reportOperation(operation, 'ok', {attributes: {stage}});
}

function tokenOutcome(failure: 'network' | 'denied' | 'server'): OperationOutcome {
  if (failure === 'network') return 'network';
  return failure === 'denied' ? 'blocked' : 'unknown';
}

function ensureConfigured(): boolean {
  if (!WEB_CLIENT_ID) return false;
  if (configured) return true;
  GoogleSignin.configure({webClientId: WEB_CLIENT_ID, offlineAccess: false});
  configured = true;
  return true;
}

function start(): void {
  if (started) return;
  started = true;
  try {
    state.update({available: ensureConfigured()});
  } catch (error) {
    report('auth.initialize', diagnostic(error), 'configure', error);
    state.update({available: Boolean(WEB_CLIENT_ID)});
  }
  try {
    onAuthStateChanged(getAuth(), (user) => {
      state.update({ready: true, account: toAccount(user)});
    });
  } catch (error) {
    started = false;
    report('auth.initialize', diagnostic(error), 'listener', error);
    state.update({ready: true, available: false});
  }
}

type GoogleToken = {kind: 'token'; idToken: string} | {kind: 'cancelled'} | {kind: 'unavailable'};

async function googleIdToken(operation: string, stages: {current: string}): Promise<GoogleToken> {
  stages.current = 'configure';
  if (!ensureConfigured()) {
    report(operation, 'not_configured', stages.current);
    return {kind: 'unavailable'};
  }
  stages.current = 'play_services';
  await GoogleSignin.hasPlayServices({showPlayServicesUpdateDialog: true});
  stages.current = 'google';
  const result = await GoogleSignin.signIn();
  if (result.type !== 'success') {
    report(operation, 'cancelled', stages.current);
    return {kind: 'cancelled'};
  }
  if (!result.data.idToken) {
    report(operation, 'no_id_token', stages.current);
    return {kind: 'unavailable'};
  }
  return {kind: 'token', idToken: result.data.idToken};
}

async function performSignIn(): Promise<boolean> {
  const stages = {current: 'configure'};
  state.update({signingIn: true, error: null});
  try {
    const google = await googleIdToken('auth.sign_in', stages);
    if (google.kind !== 'token') {
      state.update({signingIn: false, error: google.kind === 'unavailable' ? 'sign-in unavailable' : null});
      return false;
    }
    stages.current = 'firebase';
    const credential = await signInWithCredential(getAuth(), GoogleAuthProvider.credential(google.idToken));
    succeed('auth.sign_in', stages.current);
    state.emitSignIn({uid: credential.user.uid, newUser: getAdditionalUserInfo(credential)?.isNewUser === true});
    state.update({account: toAccount(credential.user), signingIn: false});
    return true;
  } catch (error) {
    const code = diagnostic(error);
    report('auth.sign_in', code, stages.current, error);
    state.update({signingIn: false, error: isSilentDiagnostic(code) ? null : errorCode(error) || 'sign-in failed'});
    return false;
  }
}

function signIn(): Promise<boolean> {
  signingIn ??= performSignIn().finally(() => {
    signingIn = null;
  });
  return signingIn;
}

async function signOut(): Promise<void> {
  try {
    await signOutOfFirebase(getAuth());
  } catch (error) {
    report('auth.sign_out', diagnostic(error), 'firebase', error);
    throw new Error('Sign-out could not be completed');
  }
  state.update({account: null});
  try {
    if (configured) await GoogleSignin.signOut();
    succeed('auth.sign_out', 'google');
  } catch (error) {
    report('auth.sign_out', diagnostic(error), 'google', error);
  }
}

export async function reauthenticateWithOutcome(): Promise<ReauthOutcome> {
  const user = getAuth().currentUser;
  if (user === null) return 'failed';
  const stages = {current: 'configure'};
  try {
    const google = await googleIdToken('auth.reauthenticate', stages);
    if (google.kind === 'cancelled') return 'cancelled';
    if (google.kind === 'unavailable') return 'failed';
    stages.current = 'firebase';
    const refreshed = await reauthenticateWithCredential(user, GoogleAuthProvider.credential(google.idToken));
    if (refreshed.user.uid === user.uid && getAuth().currentUser?.uid === user.uid) {
      succeed('auth.reauthenticate', stages.current);
      return 'ok';
    }
    report('auth.reauthenticate', 'user_mismatch', 'identity');
    return 'cancelled';
  } catch (error) {
    const code = diagnostic(error);
    report('auth.reauthenticate', code, stages.current, error);
    return isSilentDiagnostic(code) ? 'cancelled' : 'failed';
  }
}

async function reauthenticate(): Promise<boolean> {
  return (await reauthenticateWithOutcome()) === 'ok';
}

async function revokeGoogleAccess(): Promise<void> {
  if (!configured) return;
  let stage = 'revoke_access';
  try {
    await GoogleSignin.revokeAccess();
    stage = 'sign_out';
    await GoogleSignin.signOut();
  } catch (error) {
    report('auth.delete_cleanup', diagnostic(error), stage, error);
  }
}

async function deleteUser(): Promise<DeleteUserResult> {
  const user = getAuth().currentUser;
  if (user === null) return 'failed';
  try {
    await removeFirebaseUser(user);
  } catch (error) {
    const code = diagnostic(error);
    if (code === 'requires_recent_login') {
      reportOperation('auth.delete', 'blocked', {attributes: {stage: 'delete', error_code: code}});
      return 'requires-recent-login';
    }
    report('auth.delete', code, 'delete', error);
    return 'failed';
  }
  await revokeGoogleAccess();
  state.update({account: null});
  succeed('auth.delete', 'delete');
  return 'deleted';
}

const readIdToken = createIdTokenReader<User>({
  currentUser: () => getAuth().currentUser,
  readToken: (user, forceRefresh) => readFirebaseIdToken(user, forceRefresh),
  diagnosticCode: diagnostic,
  report: (failure, code, error) => reportOperation('auth.token', tokenOutcome(failure), {error, attributes: {error_code: code}}),
});

export const auth: AuthAdapter = {
  start,
  getSession: () => state.get(),
  subscribe: (listener) => state.subscribe(listener),
  signIn,
  signInOpensBrowser: () => false,
  cancelSignIn: () => undefined,
  signOut,
  reauthenticate,
  deleteUser,
  getIdToken: (forceRefresh) => readIdToken(forceRefresh),
};

export function subscribeSignIns(listener: SignInListener): () => void {
  return state.subscribeSignIns(listener);
}
