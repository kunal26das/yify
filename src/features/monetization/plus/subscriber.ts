import type {EntitlementSnapshot} from '../public/types';
import {PLUS_ENTITLEMENT} from '../public/types';
import {NO_ENTITLEMENT, storeOf} from './adapter';
import {purchaseError} from './purchaseErrors';

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function time(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function present(value: unknown): boolean {
  return value !== null && value !== undefined;
}

function requestTime(body: Json, now: number): number {
  const millis = body.request_date_ms;
  if (typeof millis === 'number' && Number.isFinite(millis)) return millis;
  return time(body.request_date) ?? now;
}

function latest(value: unknown): Json | null {
  return Array.isArray(value) && value.length > 0 ? record(value[value.length - 1]) : null;
}

export function subscriberEntitlement(body: unknown, now: number): EntitlementSnapshot {
  const root = record(body);
  const subscriber = record(root?.subscriber);
  if (root === null || subscriber === null) throw purchaseError('unknown');
  const managementUrl = text(subscriber.management_url);
  const none: EntitlementSnapshot = {...NO_ENTITLEMENT, managementUrl};
  const entitlement = record(record(subscriber.entitlements)?.[PLUS_ENTITLEMENT]);
  const productId = text(entitlement?.product_identifier);
  if (entitlement === null || productId === null) return none;
  const subscription = record(record(subscriber.subscriptions)?.[productId]);
  const purchase = subscription ?? latest(record(subscriber.non_subscriptions)?.[productId]);
  if (purchase === null) return none;
  const expires = time(entitlement.expires_date);
  if (present(entitlement.expires_date) && expires === null) return none;
  if (expires !== null && expires <= requestTime(root, now)) return none;
  const store = text(purchase.store);
  const billingIssue = subscription !== null && present(subscription.billing_issues_detected_at);
  const willRenew = subscription !== null && expires !== null && store !== 'promotional'
    && !present(subscription.unsubscribe_detected_at) && !billingIssue;
  return {
    active: true,
    productId,
    store: storeOf(store),
    expiresAt: expires === null ? null : new Date(expires).toISOString(),
    willRenew,
    billingIssue,
    managementUrl,
  };
}
