import type {DesktopSignInFailure, DesktopSignInFailureReason, DesktopSignInResult} from '@/core/platform/desktop';

export const DESKTOP_SIGN_IN_ERROR: Readonly<Record<DesktopSignInFailure, string>> = {
  busy: 'desktop/busy',
  cancelled: 'desktop/cancelled',
  denied: 'desktop/denied',
  timeout: 'desktop/timeout',
  browser: 'desktop/browser',
  failed: 'desktop/failed',
  unavailable: 'sign-in unavailable',
};

const FAILURE_DIAGNOSTICS: Readonly<Record<DesktopSignInFailureReason, string>> = {
  port: 'loopback_unavailable',
  network: 'network_request_failed',
  token: 'token_exchange_failed',
  authorization: 'authorization_failed',
  callback: 'invalid_callback',
};

const STATUS_DIAGNOSTICS: Readonly<Record<Exclude<DesktopSignInFailure, 'failed'>, string>> = {
  busy: 'in_progress',
  cancelled: 'cancelled',
  denied: 'access_denied',
  timeout: 'timeout',
  browser: 'browser_unavailable',
  unavailable: 'not_configured',
};

export type DesktopSignInFailureResult = Exclude<DesktopSignInResult, {status: 'ok'}>;

export function desktopSignInDiagnostic(result: DesktopSignInFailureResult): string {
  if (result.status !== 'failed') return STATUS_DIAGNOSTICS[result.status];
  return result.reason === undefined ? 'unknown' : FAILURE_DIAGNOSTICS[result.reason];
}
