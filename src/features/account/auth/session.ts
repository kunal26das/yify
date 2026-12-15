import type {AuthSession} from '@/core/domain/account';
import {INITIAL_AUTH_SESSION} from '@/core/domain/account';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface SignInResult {
  uid: string;
  newUser: boolean;
}

export interface SessionAdapter {
  start(): void;
  getSession(): AuthSession;
  subscribe(listener: () => void): () => void;
  signIn(): Promise<boolean>;
  subscribeSignIns(listener: (event: SignInResult) => void): () => void;
}

export interface SessionEffects {
  interactiveSignIn(event: SignInResult): void;
  signedInChanged(signedIn: boolean): void;
}

export type UidListener = (uid: string | null) => void;

export interface Session {
  store: Store<AuthSession>;
  start(): void;
  getSession(): AuthSession;
  subscribeUid(listener: UidListener): () => void;
  isNewUser(): boolean;
  signIn(): Promise<boolean>;
  dismissError(): void;
}

export const SERVER_SESSION: AuthSession = INITIAL_AUTH_SESSION;

function sameSession(a: AuthSession, b: AuthSession): boolean {
  if (a === b) return true;
  if (a.ready !== b.ready || a.signingIn !== b.signingIn || a.available !== b.available || a.error !== b.error) return false;
  if (a.account === b.account) return true;
  if (a.account === null || b.account === null) return false;
  return a.account.uid === b.account.uid && a.account.name === b.account.name
    && a.account.email === b.account.email && a.account.photoUrl === b.account.photoUrl;
}

export function createSession(adapter: SessionAdapter, effects: SessionEffects): Session {
  const listeners = new Set<UidListener>();
  let dismissedError: string | null = null;
  let emittedUid: string | null | undefined;
  let newUserUid: string | null = null;
  let started = false;

  const view = (): AuthSession => {
    const session = adapter.getSession();
    if (session.error === null) dismissedError = null;
    return session.error !== null && session.error === dismissedError ? {...session, error: null} : session;
  };

  const store = createStore<AuthSession>({load: view, equals: sameSession, serverState: SERVER_SESSION});

  const emitUid = (): void => {
    const session = adapter.getSession();
    if (!session.ready || session.signingIn) return;
    const uid = session.account?.uid ?? null;
    if (uid === emittedUid) return;
    emittedUid = uid;
    if (newUserUid !== uid) newUserUid = null;
    effects.signedInChanged(uid !== null);
    for (const listener of [...listeners]) {
      try {
        listener(uid);
      } catch {
        continue;
      }
    }
  };

  const sync = (): void => {
    store.set(view);
    emitUid();
  };

  return {
    store,
    start() {
      if (started) return;
      started = true;
      adapter.subscribe(sync);
      adapter.subscribeSignIns((event) => {
        newUserUid = event.newUser ? event.uid : null;
        effects.interactiveSignIn(event);
      });
      adapter.start();
      sync();
    },
    getSession: () => store.get(),
    subscribeUid(listener) {
      listeners.add(listener);
      if (emittedUid !== undefined) listener(emittedUid);
      return () => {
        listeners.delete(listener);
      };
    },
    isNewUser: () => newUserUid !== null && newUserUid === (emittedUid ?? null),
    signIn: () => adapter.signIn(),
    dismissError() {
      const error = adapter.getSession().error;
      if (error === null) return;
      dismissedError = error;
      store.set(view);
    },
  };
}
