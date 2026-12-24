import {hasOwn} from '@/core/domain/objects';
import type {OperationOutcome} from '@/core/platform/telemetry/operations';

export interface GoogleStatusCodes {
  SIGN_IN_CANCELLED: string;
  IN_PROGRESS: string;
  PLAY_SERVICES_NOT_AVAILABLE: string;
}

const FIREBASE_DIAGNOSTIC_CODES: ReadonlySet<string> = new Set([
  'auth/network-request-failed', 'auth/too-many-requests', 'auth/user-disabled',
  'auth/invalid-credential', 'auth/account-exists-with-different-credential',
  'auth/credential-already-in-use', 'auth/operation-not-allowed', 'auth/invalid-api-key',
  'auth/app-not-authorized', 'auth/unauthorized-domain', 'auth/internal-error',
  'auth/requires-recent-login', 'auth/user-token-expired', 'auth/invalid-user-token',
  'auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported',
  'auth/user-mismatch', 'auth/user-not-found',
]);

const GOOGLE_PLAY_CODES: Readonly<Record<string, string>> = {
  NULL_PRESENTER: 'presenter_unavailable',
  7: 'network_request_failed',
  8: 'internal_error',
  10: 'developer_error',
  15: 'timeout',
  17: 'api_unavailable',
  12500: 'sign_in_failed',
};

const OUTCOMES: Readonly<Record<string, OperationOutcome>> = {
  cancelled: 'cancelled',
  in_progress: 'cancelled',
  popup_closed_by_user: 'cancelled',
  cancelled_popup_request: 'cancelled',
  user_mismatch: 'cancelled',
  access_denied: 'cancelled',
  network_request_failed: 'network',
  timeout: 'timeout',
  too_many_requests: 'http_429',
  popup_blocked: 'blocked',
  operation_not_supported_in_this_environment: 'blocked',
  web_storage_unsupported: 'blocked',
  browser_unavailable: 'blocked',
  loopback_unavailable: 'blocked',
  play_services_unavailable: 'configuration',
  presenter_unavailable: 'configuration',
  developer_error: 'configuration',
  api_unavailable: 'configuration',
  invalid_api_key: 'configuration',
  app_not_authorized: 'configuration',
  unauthorized_domain: 'configuration',
  operation_not_allowed: 'configuration',
  not_configured: 'configuration',
  no_id_token: 'configuration',
};

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String((error as {code: unknown}).code) : '';
}

export function authDiagnosticCode(error: unknown, google?: GoogleStatusCodes): string {
  try {
    const code = errorCode(error);
    if (google !== undefined) {
      if (code === google.SIGN_IN_CANCELLED) return 'cancelled';
      if (code === google.IN_PROGRESS) return 'in_progress';
      if (code === google.PLAY_SERVICES_NOT_AVAILABLE) return 'play_services_unavailable';
      if (hasOwn(GOOGLE_PLAY_CODES, code)) return GOOGLE_PLAY_CODES[code];
    }
    return FIREBASE_DIAGNOSTIC_CODES.has(code) ? code.slice(5).replace(/-/g, '_') : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function authOutcome(diagnostic: string): OperationOutcome {
  return hasOwn(OUTCOMES, diagnostic) ? OUTCOMES[diagnostic] : 'unknown';
}

export function isSilentDiagnostic(diagnostic: string): boolean {
  return authOutcome(diagnostic) === 'cancelled';
}
