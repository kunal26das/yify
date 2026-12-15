import type {AuthTokenFailure} from '@/core/domain/account';
import {AuthTokenError} from '@/core/domain/account';

const DENIED_CODES: ReadonlySet<string> = new Set(['user_disabled', 'user_token_expired', 'invalid_user_token', 'requires_recent_login']);

export interface IdTokenReaderOptions<User extends {uid: string}> {
  currentUser(): User | null | undefined;
  readToken(user: User, forceRefresh: boolean): Promise<string>;
  diagnosticCode(error: unknown): string;
  report(failure: AuthTokenFailure, code: string, error: unknown): void;
}

export type IdTokenReader = (forceRefresh?: boolean) => Promise<string | null>;

export function tokenFailure(code: string): AuthTokenFailure {
  if (code === 'network_request_failed') return 'network';
  return DENIED_CODES.has(code) ? 'denied' : 'server';
}

export function createIdTokenReader<User extends {uid: string}>(options: IdTokenReaderOptions<User>): IdTokenReader {
  let pending: {uid: string; force: boolean; promise: Promise<string | null>} | null = null;

  const readUser = (): User | null | undefined => {
    try {
      return options.currentUser();
    } catch (error) {
      options.report('server', options.diagnosticCode(error), error);
      throw new AuthTokenError('server');
    }
  };

  return (forceRefresh = false) => {
    let user: User | null | undefined;
    try {
      user = readUser();
    } catch (error) {
      return Promise.reject(error);
    }
    if (!user) return Promise.resolve(null);
    if (pending !== null && pending.uid === user.uid && (pending.force || !forceRefresh)) return pending.promise;
    const requested = user;
    const promise: Promise<string | null> = Promise.resolve()
      .then(() => options.readToken(requested, forceRefresh))
      .then((token) => (readUser()?.uid === requested.uid ? token : null))
      .catch((error: unknown) => {
        if (error instanceof AuthTokenError) throw error;
        if (readUser()?.uid !== requested.uid) return null;
        const code = options.diagnosticCode(error);
        const failure = tokenFailure(code);
        options.report(failure, code, error);
        throw new AuthTokenError(failure);
      })
      .finally(() => {
        if (pending?.promise === promise) pending = null;
      });
    pending = {uid: requested.uid, force: forceRefresh, promise};
    return promise;
  };
}
