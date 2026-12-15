import type {Auth, GoogleAuthProvider, User, UserCredential} from 'firebase/auth';
import type {Account} from '@/core/domain/account';
import {firebaseApiKey, firebaseAuthEmulatorUrl, loadFirebaseApp} from '@/core/platform/firebase/webApp';
import type {OperationOutcome} from '@/core/platform/telemetry/operations';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {authDiagnosticCode, authOutcome, errorCode, isSilentDiagnostic} from './authErrors';
import {createAuthState} from './authState';
import type {AuthAdapter, DeleteUserResult, SignInEvent, SignInListener} from './firebaseAuth';
import {createIdTokenReader} from './idToken';

export type {AuthAdapter, DeleteUserResult, SignInEvent, SignInListener};

type AuthSdk = typeof import('firebase/auth');

interface LoadedAuth {
  sdk: AuthSdk;
  auth: Auth;
}

type IdleWindow = Window & {requestIdleCallback?: (callback: () => void, options?: {timeout: number}) => number};

export const REDIRECT_FLAG = 'v2.auth.redirect';
export const REAUTH_MARK = 'v2.auth.reauth';
export const IDLE_LOAD_MS = 1500;
const REAUTH_WINDOW_MS = 5 * 60_000;
const POPUP_FALLBACK: ReadonlySet<string> = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/cancelled-popup-request',
]);

const state = createAuthState();
let started = false;
let loading: Promise<LoadedAuth | null> | null = null;
let loaded: LoadedAuth | null = null;
let signingIn: Promise<boolean> | null = null;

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

function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    return;
  }
}

function removeSession(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

export function persistedSessionKey(apiKey: string): string {
  return `firebase:authUser:${apiKey}:[DEFAULT]`;
}

function hasPersistedSession(): boolean {
  const apiKey = firebaseApiKey();
  if (apiKey === null) return false;
  try {
    return window.localStorage.getItem(persistedSessionKey(apiKey)) !== null;
  } catch {
    return false;
  }
}

function scheduleIdle(work: () => void): void {
  const idle = (window as IdleWindow).requestIdleCallback;
  if (typeof idle === 'function') idle.call(window, work, {timeout: IDLE_LOAD_MS});
  else setTimeout(work, IDLE_LOAD_MS);
}

function initialize(sdk: AuthSdk, app: Parameters<AuthSdk['initializeAuth']>[0]): Auth {
  try {
    return sdk.initializeAuth(app, {persistence: sdk.browserLocalPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver});
  } catch (error) {
    if (errorCode(error) !== 'auth/already-initialized') throw error;
    return sdk.getAuth(app);
  }
}

function loadAuth(): Promise<LoadedAuth | null> {
  loading ??= (async () => {
    const app = await loadFirebaseApp();
    if (app === null) throw new Error('Firebase is unavailable');
    const sdk = await import('firebase/auth');
    const instance = initialize(sdk, app);
    const emulator = firebaseAuthEmulatorUrl();
    if (emulator !== null) sdk.connectAuthEmulator(instance, emulator, {disableWarnings: true});
    await instance.authStateReady();
    sdk.onAuthStateChanged(instance, (user) => {
      state.update({ready: true, account: toAccount(user)});
    });
    loaded = {sdk, auth: instance};
    return loaded;
  })().catch((error: unknown) => {
    report('auth.initialize', authDiagnosticCode(error), 'load', error);
    loading = null;
    state.update({ready: true, available: false, signingIn: false});
    return null;
  });
  return loading;
}

function googleProvider(sdk: AuthSdk): GoogleAuthProvider {
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  return provider;
}

function markReauthenticated(uid: string): void {
  writeSession(REAUTH_MARK, JSON.stringify({uid, at: Date.now()}));
}

function consumeReauthentication(uid: string): boolean {
  const raw = readSession(REAUTH_MARK);
  if (raw === null) return false;
  removeSession(REAUTH_MARK);
  try {
    const mark = JSON.parse(raw) as {uid?: unknown; at?: unknown};
    const age = typeof mark.at === 'number' ? Date.now() - mark.at : -1;
    return mark.uid === uid && age >= 0 && age <= REAUTH_WINDOW_MS;
  } catch {
    return false;
  }
}

function completeSignIn(ready: LoadedAuth, credential: UserCredential, stage: string): void {
  succeed('auth.sign_in', stage);
  state.emitSignIn({uid: credential.user.uid, newUser: ready.sdk.getAdditionalUserInfo(credential)?.isNewUser === true});
  state.update({account: toAccount(credential.user), signingIn: false, error: null});
}

async function completeRedirect(): Promise<void> {
  const ready = await loadAuth();
  if (ready === null) {
    removeSession(REDIRECT_FLAG);
    return;
  }
  try {
    const result = await ready.sdk.getRedirectResult(ready.auth);
    if (result?.operationType === 'reauthenticate') markReauthenticated(result.user.uid);
    else if (result !== null) completeSignIn(ready, result, 'redirect');
  } catch (error) {
    const code = authDiagnosticCode(error);
    report('auth.sign_in', code, 'redirect_result', error);
    if (!isSilentDiagnostic(code)) state.update({error: errorCode(error) || 'sign-in failed'});
  } finally {
    removeSession(REDIRECT_FLAG);
    state.update({signingIn: false});
  }
}

function start(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (readSession(REDIRECT_FLAG) === '1') {
    state.update({available: true, ready: false, signingIn: true});
    void completeRedirect();
    return;
  }
  if (hasPersistedSession()) {
    state.update({available: true, ready: false});
    scheduleIdle(() => {
      void loadAuth();
    });
    return;
  }
  state.update({available: true, ready: true});
}

async function redirectInstead(ready: LoadedAuth, run: () => Promise<never>, operation: string): Promise<boolean> {
  writeSession(REDIRECT_FLAG, '1');
  try {
    await run();
    return false;
  } catch (error) {
    removeSession(REDIRECT_FLAG);
    const code = authDiagnosticCode(error);
    report(operation, code, 'redirect', error);
    if (operation === 'auth.sign_in') state.update({signingIn: false, error: isSilentDiagnostic(code) ? null : errorCode(error) || 'sign-in failed'});
    return false;
  }
}

async function performSignIn(): Promise<boolean> {
  state.update({signingIn: true, error: null});
  const ready = await loadAuth();
  if (ready === null) {
    state.update({signingIn: false, error: 'sign-in unavailable'});
    return false;
  }
  const provider = googleProvider(ready.sdk);
  try {
    completeSignIn(ready, await ready.sdk.signInWithPopup(ready.auth, provider), 'popup');
    return true;
  } catch (error) {
    const code = authDiagnosticCode(error);
    report('auth.sign_in', code, 'popup', error);
    if (POPUP_FALLBACK.has(errorCode(error))) return redirectInstead(ready, () => ready.sdk.signInWithRedirect(ready.auth, provider), 'auth.sign_in');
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
  const ready = loaded ?? (loading !== null || hasPersistedSession() ? await loadAuth() : null);
  if (ready !== null) {
    try {
      await ready.sdk.signOut(ready.auth);
    } catch (error) {
      report('auth.sign_out', authDiagnosticCode(error), 'firebase', error);
      throw new Error('Sign-out could not be completed');
    }
    succeed('auth.sign_out', 'firebase');
  }
  state.update({account: null});
}

async function reauthenticate(): Promise<boolean> {
  const ready = await loadAuth();
  const user = ready?.auth.currentUser ?? null;
  if (ready === null || user === null) return false;
  if (consumeReauthentication(user.uid)) {
    succeed('auth.reauthenticate', 'redirect');
    return true;
  }
  const provider = googleProvider(ready.sdk);
  try {
    const result = await ready.sdk.reauthenticateWithPopup(user, provider);
    const matches = result.user.uid === user.uid && ready.auth.currentUser?.uid === user.uid;
    if (matches) succeed('auth.reauthenticate', 'popup');
    else report('auth.reauthenticate', 'user_mismatch', 'identity');
    return matches;
  } catch (error) {
    report('auth.reauthenticate', authDiagnosticCode(error), 'popup', error);
    if (POPUP_FALLBACK.has(errorCode(error))) return redirectInstead(ready, () => ready.sdk.reauthenticateWithRedirect(user, provider), 'auth.reauthenticate');
    return false;
  }
}

async function deleteUser(): Promise<DeleteUserResult> {
  const ready = await loadAuth();
  const user = ready?.auth.currentUser ?? null;
  if (ready === null || user === null) return 'failed';
  try {
    await ready.sdk.deleteUser(user);
  } catch (error) {
    const code = authDiagnosticCode(error);
    if (code === 'requires_recent_login') {
      reportOperation('auth.delete', 'blocked', {attributes: {stage: 'delete', error_code: code}});
      return 'requires-recent-login';
    }
    report('auth.delete', code, 'delete', error);
    return 'failed';
  }
  state.update({account: null});
  succeed('auth.delete', 'delete');
  return 'deleted';
}

const readIdToken = createIdTokenReader<User>({
  currentUser: () => loaded?.auth.currentUser ?? null,
  readToken: (user, forceRefresh) => (loaded === null ? Promise.reject(new Error('Auth is not loaded')) : loaded.sdk.getIdToken(user, forceRefresh)),
  diagnosticCode: (error) => authDiagnosticCode(error),
  report: (failure, code, error) => reportOperation('auth.token', tokenOutcome(failure), {error, attributes: {error_code: code}}),
});

async function getIdToken(forceRefresh?: boolean): Promise<string | null> {
  if (loaded === null && started && !state.get().ready) await loadAuth();
  return readIdToken(forceRefresh);
}

export const auth: AuthAdapter = {
  start,
  getSession: () => state.get(),
  subscribe: (listener) => state.subscribe(listener),
  signIn,
  signOut,
  reauthenticate,
  deleteUser,
  getIdToken,
};

export function subscribeSignIns(listener: SignInListener): () => void {
  return state.subscribeSignIns(listener);
}
