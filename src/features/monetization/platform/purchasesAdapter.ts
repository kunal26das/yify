import type {PurchasesAdapter} from '../plus/adapter';
import type {CustomerSnapshot, PurchaseError} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';
import {subscriberEntitlement} from '../plus/subscriber';

const API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';

export const SUBSCRIBERS_ENDPOINT = 'https://api.revenuecat.com/v1/subscribers/';
export const SUBSCRIBER_TIMEOUT_MS = 10_000;

export type SubscriberFetch = (url: string, init: {method: 'GET'; headers: Record<string, string>; signal: AbortSignal}) => Promise<{status: number; json(): Promise<unknown>}>;

export interface SubscriberReader {
  apiKey: string;
  fetch: SubscriberFetch;
  now(): number;
  timeoutMs: number;
}

function statusError(status: number): PurchaseError {
  if (status === 401 || status === 403) return purchaseError('configuration', String(status));
  if (status === 429 || status >= 500) return purchaseError('store', String(status));
  return purchaseError('unknown', String(status));
}

export async function readSubscriber(uid: string, reader: SubscriberReader): Promise<CustomerSnapshot> {
  if (reader.apiKey === '') throw purchaseError('configuration');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), reader.timeoutMs);
  try {
    let response: {status: number; json(): Promise<unknown>};
    try {
      response = await reader.fetch(`${SUBSCRIBERS_ENDPOINT}${encodeURIComponent(uid)}`, {
        method: 'GET',
        headers: {Authorization: `Bearer ${reader.apiKey}`, Accept: 'application/json', 'X-Platform': 'android'},
        signal: controller.signal,
      });
    } catch {
      throw purchaseError('network');
    }
    if (response.status !== 200) throw statusError(response.status);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw purchaseError(controller.signal.aborted ? 'network' : 'unknown');
    }
    return {appUserId: uid, entitlement: subscriberEntitlement(body, reader.now())};
  } finally {
    clearTimeout(timer);
  }
}

let current: string | null = null;

function defaultReader(): SubscriberReader {
  return {apiKey: API_KEY, fetch: (url, init) => fetch(url, init), now: () => Date.now(), timeoutMs: SUBSCRIBER_TIMEOUT_MS};
}

function readCurrent(): Promise<CustomerSnapshot> {
  return current === null ? Promise.reject(purchaseError('configuration')) : readSubscriber(current, defaultReader());
}

export const purchasesAdapter: PurchasesAdapter = {
  hasKey: API_KEY.length > 0,
  identify(uid) {
    current = uid;
    return readSubscriber(uid, defaultReader());
  },
  getCustomer: readCurrent,
  getOffers() {
    return Promise.resolve([]);
  },
  purchase() {
    return Promise.reject(purchaseError('not_allowed'));
  },
  restore: readCurrent,
};
