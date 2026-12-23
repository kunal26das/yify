import type {Auth, GoogleAuthProvider, User, UserCredential} from 'firebase/auth';
import type {Account} from '@/core/domain/account';
import type {DesktopGoogleSignIn} from '@/core/platform/desktop';
import {desktopGoogleSignIn, isDesktopApp} from '@/core/platform/desktop';
import {firebaseApiKey, firebaseAuthEmulatorUrl, loadFirebaseApp} from '@/core/platform/firebase/webApp';
import type {OperationOutcome} from '@/core/platform/telemetry/operations';
import {reportOperation} from '@/core/platform/telemetry/operations';
import {authDiagnosticCode, authOutcome, errorCode, isSilentDiagnostic} from './authErrors';
import {createAuthState} from './authState';
import {DESKTOP_SIGN_IN_ERROR, desktopSignInDiagnostic} from './desktopSignIn';
import type {AuthAdapter, DeleteUserResult, ReauthOutcome, SignInEvent, SignInListener} from './firebaseAuth';
import {createIdTokenReader} from './idToken';

export type {AuthAdapter, DeleteUserResult, ReauthOutcome, SignInEvent, SignInListener};

type AuthSdk = typeof import('firebase/auth');

interface LoadedAuth {
  sdk: AuthSdk;
  auth: Auth;
}

type IdleWindow = Window & {requestIdleCallback?: (callback: () => void, options?: {timeout: number}) => number};

export const REDIRECT_FLAG = 'v2.auth.redirect';
export const REDIRECT_REAUTH = 'v2.auth.redirect.reauth';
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

function fail(operation: string, stage: string, error: unknown): string | null {
  const code = authDiagnosticCode(error);
  report(operation, code, stage, error);
  return isSilentDiagnostic(code) ? null : errorCode(error) || 'sign-in failed';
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
    state.update({ready: true});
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

async function redirectResult(ready: LoadedAuth, reauthenticating: boolean): Promise<string | null> {
  try {
    const result = await ready.sdk.getRedirectResult(ready.auth);
    if (result?.operationType === 'reauthenticate') markReauthenticated(result.user.uid);
    else if (result !== null) completeSignIn(ready, result, 'redirect');
    return null;
  } catch (error) {
    const failure = fail(reauthenticating ? 'auth.reauthenticate' : 'auth.sign_in', 'redirect_result', error);
    return reauthenticating ? null : failure;
  }
}

async function completeRedirect(reauthenticating: boolean): Promise<void> {
  const ready = await loadAuth();
  const error = ready === null ? 'sign-in unavailable' : await redirectResult(ready, reauthenticating);
  removeSession(REDIRECT_FLAG);
  removeSession(REDIRECT_REAUTH);
  state.update({signingIn: false, error});
}

function signInOpensBrowser(): boolean {
  return desktopGoogleSignIn() !== null;
}

function cancelSignIn(): void {
  desktopGoogleSignIn()?.cancel();
}

function start(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (firebaseApiKey() === null) {
    state.update({ready: true, available: false});
    return;
  }
  const available = !isDesktopApp() || signInOpensBrowser();
  if (readSession(REDIRECT_FLAG) === '1') {
    state.update({available, ready: false, signingIn: true});
    void completeRedirect(readSession(REDIRECT_REAUTH) === '1');
    return;
  }
  if (hasPersistedSession()) {
    state.update({available, ready: false});
    scheduleIdle(() => {
      void loadAuth();
    });
    return;
  }
  state.update({available, ready: true});
}

async function redirectInstead(run: () => Promise<never>, operation: string, reauthenticating: boolean): Promise<string | null> {
  writeSession(REDIRECT_FLAG, '1');
  if (reauthenticating) writeSession(REDIRECT_REAUTH, '1');
  else removeSession(REDIRECT_REAUTH);
  try {
    return await run();
  } catch (error) {
    removeSession(REDIRECT_FLAG);
    removeSession(REDIRECT_REAUTH);
    return fail(operation, 'redirect', error);
  }
}

async function signInThroughBrowser(ready: LoadedAuth, browser: DesktopGoogleSignIn): Promise<boolean> {
  const result = await browser.signIn();
  if (result.status !== 'ok') {
    report('auth.sign_in', desktopSignInDiagnostic(result), 'browser');
    state.update({signingIn: false, error: DESKTOP_SIGN_IN_ERROR[result.status]});
    return false;
  }
  try {
    const credential = ready.sdk.GoogleAuthProvider.credential(result.idToken);
    completeSignIn(ready, await ready.sdk.signInWithCredential(ready.auth, credential), 'browser');
    return true;
  } catch (error) {
    state.update({signingIn: false, error: fail('auth.sign_in', 'credential', error)});
    return false;
  }
}

async function performSignIn(): Promise<boolean> {
  const browser = desktopGoogleSignIn();
  if (browser === null && isDesktopApp()) {
    report('auth.sign_in', 'not_configured', 'browser');
    state.update({signingIn: false, error: DESKTOP_SIGN_IN_ERROR.unavailable});
    return false;
  }
  const signedIn = state.get().account !== null;
  state.update({signingIn: true, error: null});
  const ready = await loadAuth();
  if (ready === null) {
    state.update({signingIn: false, error: 'sign-in unavailable'});
    return false;
  }
  const restored = ready.auth.currentUser;
  if (!signedIn && restored !== null) {
    state.update({account: toAccount(restored), signingIn: false});
    return true;
  }
  if (browser !== null) return signInThroughBrowser(ready, browser);
  const provider = googleProvider(ready.sdk);
  try {
    completeSignIn(ready, await ready.sdk.signInWithPopup(ready.auth, provider), 'popup');
    return true;
  } catch (error) {
    const popupFailure = fail('auth.sign_in', 'popup', error);
    const failure = POPUP_FALLBACK.has(errorCode(error))
      ? await redirectInstead(() => ready.sdk.signInWithRedirect(ready.auth, provider), 'auth.sign_in', false)
      : popupFailure;
    state.update({signingIn: false, error: failure});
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

function confirmedSameUser(ready: LoadedAuth, user: User, refreshed: User, stage: string): ReauthOutcome {
  if (refreshed.uid === user.uid && ready.auth.currentUser?.uid === user.uid) {
    succeed('auth.reauthenticate', stage);
    return 'ok';
  }
  report('auth.reauthenticate', 'user_mismatch', 'identity');
  return 'cancelled';
}

async function reauthenticateThroughBrowser(ready: LoadedAuth, user: User): Promise<ReauthOutcome> {
  const browser = desktopGoogleSignIn();
  if (browser === null) {
    report('auth.reauthenticate', 'not_configured', 'browser');
    return 'failed';
  }
  const result = await browser.signIn();
  if (result.status !== 'ok') {
    const code = desktopSignInDiagnostic(result);
    report('auth.reauthenticate', code, 'browser');
    return isSilentDiagnostic(code) ? 'cancelled' : 'failed';
  }
  try {
    const refreshed = await ready.sdk.reauthenticateWithCredential(user, ready.sdk.GoogleAuthProvider.credential(result.idToken));
    return confirmedSameUser(ready, user, refreshed.user, 'browser');
  } catch (error) {
    return fail('auth.reauthenticate', 'credential', error) === null ? 'cancelled' : 'failed';
  }
}

export async function reauthenticateWithOutcome(): Promise<ReauthOutcome> {
  const ready = await loadAuth();
  const user = ready?.auth.currentUser ?? null;
  if (ready === null || user === null) return 'failed';
  if (consumeReauthentication(user.uid)) {
    succeed('auth.reauthenticate', 'redirect');
    return 'ok';
  }
  if (isDesktopApp()) return reauthenticateThroughBrowser(ready, user);
  const provider = googleProvider(ready.sdk);
  try {
    const result = await ready.sdk.reauthenticateWithPopup(user, provider);
    return confirmedSameUser(ready, user, result.user, 'popup');
  } catch (error) {
    const popupFailure = fail('auth.reauthenticate', 'popup', error);
    const failure = POPUP_FALLBACK.has(errorCode(error))
      ? await redirectInstead(() => ready.sdk.reauthenticateWithRedirect(user, provider), 'auth.reauthenticate', true)
      : popupFailure;
    return failure === null ? 'cancelled' : 'failed';
  }
}

async function reauthenticate(): Promise<boolean> {
  return (await reauthenticateWithOutcome()) === 'ok';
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
  signInOpensBrowser,
  cancelSignIn,
  signOut,
  reauthenticate,
  deleteUser,
  getIdToken,
};

export function subscribeSignIns(listener: SignInListener): () => void {
  return state.subscribeSignIns(listener);
}
