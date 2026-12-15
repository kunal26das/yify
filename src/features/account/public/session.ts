import type {AuthSession} from '@/core/domain/account';
import {auth, subscribeSignIns} from '@/core/platform/auth/firebaseAuth';
import {setUserProperties, track} from '@/core/platform/telemetry/events';
import {useStore} from '@/core/store/createStore';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {accountDeleted} from '../accountEvents';
import type {SignInResult} from '../auth/session';
import {createSession} from '../auth/session';
import {SIGN_IN_FAILED} from '../signInCopy';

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

export function signIn(): Promise<boolean> {
  return session.signIn();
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
