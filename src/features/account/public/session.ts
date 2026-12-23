import type {AuthSession} from '@/core/domain/account';
import {auth, subscribeSignIns} from '@/core/platform/auth/firebaseAuth';
import {setUserProperties, track} from '@/core/platform/telemetry/events';
import {useStore} from '@/core/store/createStore';
import {dismissSnackbar, showSnackbar} from '@/core/ui/components/SnackbarHost';
import {accountDeleted} from '../accountEvents';
import {browserSignInFeedback} from '../auth/browserSignIn';
import type {SignInResult} from '../auth/session';
import {createSession} from '../auth/session';
import {BROWSER_SIGN_IN_COPY, SIGN_IN_FAILED} from '../signInCopy';

export const BROWSER_SIGN_IN_SNACKBAR = 'account.browser-sign-in';

function trackSignIn(event: SignInResult): void {
  if (event.newUser) track({name: 'sign_up', params: {method: 'google'}});
  track({name: 'login', params: {method: 'google'}});
}

const session = createSession(
  {
    start: () => auth.start(),
    getSession: () => auth.getSession(),
    subscribe: (listener) => auth.subscribe(listener),
    signIn: () => auth.signIn(),
    subscribeSignIns,
  },
  {
    interactiveSignIn: trackSignIn,
    signedInChanged: (signedIn) => setUserProperties({signed_in: signedIn}),
    unattendedSignInError: () => showSnackbar({message: SIGN_IN_FAILED, tone: 'error'}),
  },
);

function selectSession(value: AuthSession): AuthSession {
  return value;
}

export function useSession(): AuthSession {
  return useStore(session.store, selectSession);
}

export function getSession(): AuthSession {
  return session.getSession();
}

export function subscribeUid(listener: (uid: string | null) => void): () => void {
  return session.subscribeUid(listener);
}

export function isNewUser(): boolean {
  return session.isNewUser();
}

let browserSignIn: Promise<boolean> | null = null;

export function signInOpensBrowser(): boolean {
  return auth.signInOpensBrowser();
}

export function showBrowserWaiting(message: string): void {
  showSnackbar({
    message,
    action: {label: BROWSER_SIGN_IN_COPY.cancel, onPress: () => auth.cancelSignIn()},
    duration: 'indefinite',
    key: BROWSER_SIGN_IN_SNACKBAR,
  });
}

function reportBrowserOutcome(): void {
  const feedback = browserSignInFeedback(session.getSession().error);
  if (feedback === null) return;
  session.dismissError();
  showSnackbar({
    message: feedback.message,
    tone: feedback.tone,
    ...(feedback.cancellable ? {action: {label: BROWSER_SIGN_IN_COPY.cancel, onPress: () => auth.cancelSignIn()}} : {}),
  });
}

async function signInThroughBrowser(): Promise<boolean> {
  showBrowserWaiting(BROWSER_SIGN_IN_COPY.waiting);
  try {
    return await session.signIn();
  } finally {
    dismissSnackbar(BROWSER_SIGN_IN_SNACKBAR);
    reportBrowserOutcome();
  }
}

export function signIn(): Promise<boolean> {
  if (!signInOpensBrowser()) return session.signIn();
  if (browserSignIn !== null) {
    showBrowserWaiting(BROWSER_SIGN_IN_COPY.alreadyOpen);
    return Promise.resolve(false);
  }
  browserSignIn = signInThroughBrowser().finally(() => {
    browserSignIn = null;
  });
  return browserSignIn;
}

export function onAccountDeleted(listener: (uid: string) => Promise<void> | void): () => void {
  return accountDeleted.add(listener);
}

export function startSession(): void {
  session.start();
}

export function dismissSignInError(): void {
  session.dismissError();
}
