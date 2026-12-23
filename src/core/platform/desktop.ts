const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);
const SIGN_IN_FAILURES = ['busy', 'cancelled', 'denied', 'timeout', 'browser', 'failed', 'unavailable'] as const;
const SIGN_IN_FAILURE_REASONS = ['port', 'network', 'token', 'authorization', 'callback'] as const;
const ID_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_ID_TOKEN_LENGTH = 16384;

export type DesktopSignInFailure = (typeof SIGN_IN_FAILURES)[number];
export type DesktopSignInFailureReason = (typeof SIGN_IN_FAILURE_REASONS)[number];
export type DesktopSignInResult =
  | {status: 'ok'; idToken: string}
  | {status: DesktopSignInFailure; reason?: DesktopSignInFailureReason};

export interface DesktopGoogleSignIn {
  signIn(): Promise<DesktopSignInResult>;
  cancel(): void;
}

type BridgeField = 'apiOrigin' | 'isDesktop' | 'signInWithGoogle' | 'cancelGoogleSignIn';

function installedBridge(): unknown {
  return (globalThis as {yifyDesktop?: unknown}).yifyDesktop;
}

function bridgeField(bridge: unknown, field: BridgeField): unknown {
  return typeof bridge === 'object' && bridge !== null ? Reflect.get(bridge, field) : undefined;
}

function isSignInFailure(value: unknown): value is DesktopSignInFailure {
  return SIGN_IN_FAILURES.some((status) => status === value);
}

function isSignInFailureReason(value: unknown): value is DesktopSignInFailureReason {
  return SIGN_IN_FAILURE_REASONS.some((reason) => reason === value);
}

export function desktopSignInResult(value: unknown): DesktopSignInResult {
  if (typeof value !== 'object' || value === null) return {status: 'failed'};
  const status: unknown = Reflect.get(value, 'status');
  if (status === 'ok') {
    const idToken: unknown = Reflect.get(value, 'idToken');
    return typeof idToken === 'string' && idToken.length <= MAX_ID_TOKEN_LENGTH && ID_TOKEN.test(idToken) ? {status: 'ok', idToken} : {status: 'failed'};
  }
  if (!isSignInFailure(status)) return {status: 'failed'};
  const reason: unknown = Reflect.get(value, 'reason');
  return isSignInFailureReason(reason) ? {status, reason} : {status};
}

export function isDesktopApp(bridge: unknown = installedBridge()): boolean {
  return bridgeField(bridge, 'isDesktop') === true;
}

export function desktopApiOrigin(bridge: unknown = installedBridge()): string {
  const value = bridgeField(bridge, 'apiOrigin');
  if (typeof value !== 'string' || value === '') return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return '';
  }
  if (url.username !== '' || url.password !== '') return '';
  if (url.protocol === 'https:') return url.origin;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname) ? url.origin : '';
}

export function desktopGoogleSignIn(bridge: unknown = installedBridge()): DesktopGoogleSignIn | null {
  if (!isDesktopApp(bridge)) return null;
  const start = bridgeField(bridge, 'signInWithGoogle');
  const stop = bridgeField(bridge, 'cancelGoogleSignIn');
  if (typeof start !== 'function' || typeof stop !== 'function') return null;
  return {
    signIn: async () => {
      try {
        return desktopSignInResult(await Reflect.apply(start, bridge, []));
      } catch {
        return {status: 'failed'};
      }
    },
    cancel: () => {
      try {
        Reflect.apply(stop, bridge, []);
      } catch {
        return;
      }
    },
  };
}
