import {KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {V1EntitlementCache} from '@/core/storage/legacyV1';
import type {PlusEntitlement, PlusStatus, PlusStore} from '../public/types';

export const STALE_CACHE_MS = 24 * 60 * 60 * 1000;

export const FREE_ENTITLEMENT: PlusEntitlement = {
  active: false,
  productId: null,
  store: null,
  expiresAt: null,
  willRenew: false,
  billingIssue: false,
  managementUrl: null,
  status: 'free',
  source: 'none',
  appUserId: null,
  checkedAt: null,
};

export const UNKNOWN_ENTITLEMENT: PlusEntitlement = {...FREE_ENTITLEMENT, status: 'unknown'};

const STORES: ReadonlySet<string> = new Set<PlusStore>(['play_store', 'rc_billing', 'other']);
const STATUSES: ReadonlySet<string> = new Set<PlusStatus>(['unknown', 'free', 'plus']);
const SOURCES: ReadonlySet<string> = new Set<PlusEntitlement['source']>(['none', 'cache', 'store']);

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isoDate(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
}

export function decodeEntitlement(value: unknown): PlusEntitlement | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const {active, productId, store, expiresAt, willRenew, billingIssue, managementUrl, status, source, appUserId, checkedAt} = record;
  if (typeof active !== 'boolean' || typeof willRenew !== 'boolean' || typeof billingIssue !== 'boolean') return null;
  if (!nullableString(productId) || !nullableString(managementUrl) || !nullableString(appUserId) || !isoDate(expiresAt)) return null;
  if (store !== null && (typeof store !== 'string' || !STORES.has(store))) return null;
  if (typeof status !== 'string' || !STATUSES.has(status) || typeof source !== 'string' || !SOURCES.has(source)) return null;
  if (checkedAt !== null && (typeof checkedAt !== 'number' || !Number.isFinite(checkedAt))) return null;
  return {
    active,
    productId,
    store: store as PlusStore | null,
    expiresAt,
    willRenew,
    billingIssue,
    managementUrl,
    status: status as PlusStatus,
    source: source as PlusEntitlement['source'],
    appUserId,
    checkedAt,
  };
}

export function readEntitlementCache(store: KeyValueStore): PlusEntitlement | null {
  const text = store.getString(KEYS.plusEntitlement);
  if (text === undefined) return null;
  try {
    return decodeEntitlement(JSON.parse(text));
  } catch {
    return null;
  }
}

export function writeEntitlementCache(store: KeyValueStore, entitlement: PlusEntitlement): boolean {
  return store.setString(KEYS.plusEntitlement, JSON.stringify({...entitlement, source: 'cache'}));
}

export function clearEntitlementCache(store: KeyValueStore): void {
  store.remove(KEYS.plusEntitlement);
}

export function interpretCache(cache: PlusEntitlement, now: number): PlusEntitlement {
  const expires = cache.expiresAt === null ? null : Date.parse(cache.expiresAt);
  const current = expires === null || (Number.isFinite(expires) && expires > now);
  return {...cache, source: 'cache', status: cache.active && current ? 'plus' : 'free'};
}

export function bootEntitlement(cache: PlusEntitlement | null, now: number): PlusEntitlement {
  return cache === null ? UNKNOWN_ENTITLEMENT : interpretCache(cache, now);
}

export function cacheIsStale(entitlement: PlusEntitlement, now: number): boolean {
  if (entitlement.source !== 'cache') return false;
  return entitlement.checkedAt === null || now - entitlement.checkedAt > STALE_CACHE_MS;
}

export function entitlementFromV1(v1: V1EntitlementCache, uid: string): PlusEntitlement {
  return {
    ...FREE_ENTITLEMENT,
    active: v1.adsRemoved,
    expiresAt: v1.expiresAt,
    status: v1.adsRemoved ? 'plus' : 'free',
    source: 'cache',
    appUserId: uid,
  };
}
