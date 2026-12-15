import type {AuthSession} from '@/core/domain/account';
import {INITIAL_AUTH_SESSION} from '@/core/domain/account';

export interface SignInEvent {
  uid: string;
  newUser: boolean;
}

export type SignInListener = (event: SignInEvent) => void;

export interface AuthState {
  get(): AuthSession;
  update(patch: Partial<AuthSession>): void;
  subscribe(listener: () => void): () => void;
  emitSignIn(event: SignInEvent): void;
  subscribeSignIns(listener: SignInListener): () => void;
}

const FIELDS: readonly (keyof AuthSession)[] = ['ready', 'signingIn', 'available', 'account', 'error'];

function sameAccount(a: AuthSession['account'], b: AuthSession['account']): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.uid === b.uid && a.name === b.name && a.email === b.email && a.photoUrl === b.photoUrl;
}

function changed(previous: AuthSession, next: AuthSession): boolean {
  return FIELDS.some((field) => (field === 'account' ? !sameAccount(previous.account, next.account) : previous[field] !== next[field]));
}

function notify<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const listener of [...listeners]) {
    try {
      listener(value);
    } catch {
      continue;
    }
  }
}

export function createAuthState(initial: AuthSession = INITIAL_AUTH_SESSION): AuthState {
  let session = initial;
  const listeners = new Set<() => void>();
  const signIns = new Set<SignInListener>();
  return {
    get: () => session,
    update(patch) {
      const next = {...session, ...patch};
      if (!changed(session, next)) return;
      session = next;
      notify(listeners, undefined);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emitSignIn(event) {
      notify(signIns, event);
    },
    subscribeSignIns(listener) {
      signIns.add(listener);
      return () => {
        signIns.delete(listener);
      };
    },
  };
}
