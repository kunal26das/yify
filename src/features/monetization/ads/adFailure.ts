import {hasOwn} from '@/core/domain/objects';

export type AdLoadOutcome = 'ok' | 'no_fill' | 'network' | 'error';

const REASONS: Readonly<Record<string, string>> = {
  'no-fill': 'no_fill',
  'mediation-no-fill': 'no_fill',
  'network-error': 'network_error',
  'invalid-request': 'invalid_request',
  'invalid-argument': 'invalid_argument',
  'invalid-ad-string': 'invalid_ad_string',
  'app-id-missing': 'app_id_missing',
  'internal-error': 'internal_error',
  'server-error': 'server_error',
  'mediation-adapter-error': 'mediation_adapter_error',
  'mediation-data-error': 'mediation_data_error',
  'mediation-invalid-ad-size': 'mediation_invalid_ad_size',
  'ad-already-used': 'ad_already_used',
  'request-id-mismatch': 'request_id_mismatch',
  'app-not-foreground': 'app_not_foreground',
  timeout: 'timeout',
};

const NAMESPACE = 'googleMobileAds/';

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

export function adErrorCode(error: unknown): string {
  const reason = field(error, 'reason');
  if (typeof reason === 'string' && hasOwn(REASONS, reason)) return REASONS[reason];
  const code = field(error, 'code');
  if (typeof code !== 'string' || !code.startsWith(NAMESPACE)) return 'unknown';
  const legacy = code.slice(NAMESPACE.length).replace(/^error-code-/, '');
  return hasOwn(REASONS, legacy) ? REASONS[legacy] : 'unknown';
}

export function adLoadOutcome(error: unknown, online: boolean): {outcome: AdLoadOutcome; code: string} {
  const code = adErrorCode(error);
  if (code === 'no_fill') return {outcome: 'no_fill', code};
  if (code === 'network_error' || code === 'timeout' || (!online && code === 'internal_error')) return {outcome: 'network', code};
  return {outcome: 'error', code};
}
