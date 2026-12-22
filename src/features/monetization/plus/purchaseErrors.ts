import type {OperationOutcome} from '@/core/platform/telemetry/operations';

export type PurchaseErrorCode =
  | 'cancelled' | 'pending' | 'already_owned' | 'not_allowed' | 'product_unavailable'
  | 'network' | 'store' | 'configuration' | 'unknown';

export interface PurchaseError {
  code: PurchaseErrorCode;
  sdkCode: string | null;
}

const CODES: ReadonlySet<string> = new Set<PurchaseErrorCode>([
  'cancelled', 'pending', 'already_owned', 'not_allowed', 'product_unavailable', 'network', 'store', 'configuration', 'unknown',
]);

const SDK_CODES: Readonly<Record<string, PurchaseErrorCode>> = {
  '1': 'cancelled',
  '2': 'store',
  '3': 'not_allowed',
  '5': 'product_unavailable',
  '6': 'already_owned',
  '7': 'already_owned',
  '10': 'network',
  '11': 'configuration',
  '13': 'already_owned',
  '20': 'pending',
  '23': 'configuration',
  '35': 'network',
};

const WEB_CODES: Readonly<Record<number, PurchaseErrorCode>> = {
  1: 'cancelled',
  2: 'store',
  3: 'not_allowed',
  5: 'product_unavailable',
  6: 'already_owned',
  7: 'already_owned',
  10: 'network',
  11: 'configuration',
  20: 'pending',
  23: 'configuration',
};

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

export function purchaseError(code: PurchaseErrorCode, sdkCode: string | null = null): PurchaseError {
  return {code, sdkCode};
}

export function isPurchaseError(value: unknown): value is PurchaseError {
  const code = field(value, 'code');
  const sdkCode = field(value, 'sdkCode');
  return typeof code === 'string' && CODES.has(code) && (sdkCode === null || typeof sdkCode === 'string');
}

export function normalizePurchaseError(error: unknown): PurchaseError {
  if (isPurchaseError(error)) return {code: error.code, sdkCode: error.sdkCode};
  const webCode = field(error, 'errorCode');
  if (typeof webCode === 'number' && Number.isInteger(webCode)) {
    return {code: WEB_CODES[webCode] ?? 'unknown', sdkCode: String(webCode)};
  }
  const sdkCode = field(error, 'code');
  const code = typeof sdkCode === 'string' && /^\d{1,3}$/.test(sdkCode) ? sdkCode : null;
  if (field(error, 'userCancelled') === true) return {code: 'cancelled', sdkCode: code};
  if (code === null) return {code: 'unknown', sdkCode: null};
  return {code: SDK_CODES[code] ?? 'unknown', sdkCode: code};
}

export function purchaseOutcome(error: PurchaseError, online: boolean): OperationOutcome {
  switch (error.code) {
    case 'cancelled':
      return 'cancelled';
    case 'network':
      return online ? 'network' : 'offline';
    case 'store':
      return 'store';
    case 'configuration':
      return 'configuration';
    case 'pending':
    case 'already_owned':
    case 'not_allowed':
    case 'product_unavailable':
      return 'blocked';
    default:
      return online ? 'unknown' : 'offline';
  }
}
