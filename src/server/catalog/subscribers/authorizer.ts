import {
  subscriberFirebaseProjectId, subscriberOwnerUid, subscriberRevenueCatApiKey, subscriberRevenueCatProductIds,
} from '@/server/env';
import {SubscriberAccessError} from './errors';
import type {SigningKeyStore} from './firebase';
import {createFirebaseTokenVerifier} from './firebase';
import {verifyRecurringSubscription} from './revenuecat';

export interface SubscriberCall {
  host: 'firebase' | 'revenuecat';
  status: number | null;
  ms: number;
}

export type SubscriberCallObserver = (call: SubscriberCall) => void;

export type SubscriberAuthorizer = (request: Request, signal: AbortSignal, observe?: SubscriberCallObserver) => Promise<{uid: string}>;

const REVENUECAT_HOST = 'api.revenuecat.com';

function observedFetch(fetcher: typeof fetch, now: () => number, observe: SubscriberCallObserver): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const host = new URL(url).hostname === REVENUECAT_HOST ? 'revenuecat' : 'firebase';
    const started = now();
    let status: number | null = null;
    try {
      const response = await fetcher(input, init);
      status = response.status;
      return response;
    } finally {
      observe({host, status, ms: now() - started});
    }
  };
}

export interface SubscriberAuthorizerOptions {
  firebaseProjectId?: string;
  ownerUid?: string;
  revenueCatApiKey?: string;
  revenueCatProductIds?: readonly string[];
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  keys?: SigningKeyStore;
}

export function createSubscriberAuthorizer(options: SubscriberAuthorizerOptions = {}): SubscriberAuthorizer {
  const fetcher: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? 5000;
  const verifyToken = createFirebaseTokenVerifier({fetch: fetcher, now, timeoutMs, keys: options.keys});
  return async (request, signal, observe) => {
    const callFetch = observe === undefined ? fetcher : observedFetch(fetcher, now, observe);
    const header = request.headers.get('Authorization');
    if (!header || header.length > 16_384 || !/^Bearer [a-zA-Z\d_-]+\.[a-zA-Z\d_-]+\.[a-zA-Z\d_-]+$/i.test(header)) {
      throw new SubscriberAccessError(401);
    }
    const projectId = options.firebaseProjectId ?? subscriberFirebaseProjectId();
    const configuredOwner: unknown = options.ownerUid ?? subscriberOwnerUid();
    const ownerUid = typeof configuredOwner === 'string' && !configuredOwner.trim() ? undefined : configuredOwner;
    if (!projectId || !/^[a-z][a-z\d-]{4,28}[a-z\d]$/.test(projectId)
      || (ownerUid !== undefined && (typeof ownerUid !== 'string' || ownerUid.length > 128
        || ownerUid !== ownerUid.trim() || ownerUid === '.' || ownerUid === '..'
        || /[\u0000-\u001f\u007f]/.test(ownerUid)))) {
      throw new SubscriberAccessError(503);
    }
    const uid = await verifyToken(header.slice(7), projectId, signal, callFetch);
    if (signal.aborted) throw new SubscriberAccessError(503);
    if (uid === ownerUid) return {uid};
    const apiKey = options.revenueCatApiKey ?? subscriberRevenueCatApiKey();
    const configuredProducts: unknown = subscriberRevenueCatProductIds();
    const productIds = options.revenueCatProductIds ?? (typeof configuredProducts === 'string'
      ? configuredProducts.split(',').map(value => value.trim()) : undefined);
    if (!apiKey || !/^sk_[a-zA-Z\d_-]{16,500}$/.test(apiKey)
      || !productIds?.length || productIds.length > 16 || productIds.some(id => typeof id !== 'string' || !/^prod[a-zA-Z\d]{4,60}$/.test(id))) {
      throw new SubscriberAccessError(503);
    }
    await verifyRecurringSubscription(uid, {apiKey, productIds: new Set(productIds), fetch: callFetch, now, timeoutMs}, signal);
    if (signal.aborted) throw new SubscriberAccessError(503);
    return {uid};
  };
}
