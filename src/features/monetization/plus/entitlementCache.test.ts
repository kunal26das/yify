import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {KEYS} from '@/core/storage/keys';
import type {PlusEntitlement} from '../public/types';
import {memoryStore} from '../testing/memoryStore';
import {
  bootEntitlement, cacheIsStale, clearEntitlementCache, decodeEntitlement, entitlementFromV1, FREE_ENTITLEMENT, interpretCache,
  readEntitlementCache, STALE_CACHE_MS, UNKNOWN_ENTITLEMENT, writeEntitlementCache,
} from './entitlementCache';

const NOW = Date.parse('2026-12-01T00:00:00.000Z');

const PLUS: PlusEntitlement = {
  active: true,
  productId: 'remove_ads_monthly_web',
  store: 'rc_billing',
  expiresAt: '2099-01-01T00:00:00.000Z',
  willRenew: true,
  billingIssue: false,
  managementUrl: 'https://billing.example.com/manage',
  status: 'plus',
  source: 'store',
  appUserId: 'uid-a',
  checkedAt: NOW,
};

describe('entitlement cache (C1.7)', () => {
  it('stores the raw PlusEntitlement JSON under plus.entitlement.v1 with source cache', () => {
    assert.equal(KEYS.plusEntitlement, 'plus.entitlement.v1');
    const store = memoryStore();
    assert.equal(writeEntitlementCache(store, PLUS), true);
    const raw = JSON.parse(store.data.get('plus.entitlement.v1') ?? 'null');
    assert.deepEqual(raw, {...PLUS, source: 'cache'});
    assert.deepEqual(readEntitlementCache(store), {...PLUS, source: 'cache'});
    clearEntitlementCache(store);
    assert.equal(readEntitlementCache(store), null);
  });

  it('rejects malformed values', () => {
    for (const text of ['', '{', 'null', '[]', '{"active":"yes"}', JSON.stringify({...PLUS, store: 'amazon'}), JSON.stringify({...PLUS, expiresAt: 'soon'}), JSON.stringify({...PLUS, checkedAt: 'now'})]) {
      assert.equal(readEntitlementCache(memoryStore({'plus.entitlement.v1': text})), null, text);
    }
    assert.equal(decodeEntitlement({...PLUS, status: 'gold'}), null);
    assert.deepEqual(decodeEntitlement(PLUS), PLUS);
    const earlier: PlusEntitlement = {...PLUS, productId: 'remove_ads_monthly:p1m', store: 'play_store', managementUrl: null};
    assert.deepEqual(decodeEntitlement(earlier), earlier);
  });

  it('boot reads active and unexpired as plus however old, inactive or expired as free, nothing as unknown', () => {
    const ancient = {...PLUS, checkedAt: NOW - 1000 * STALE_CACHE_MS};
    assert.equal(interpretCache(ancient, NOW).status, 'plus');
    assert.equal(interpretCache({...PLUS, expiresAt: null}, NOW).status, 'plus');
    assert.equal(interpretCache({...PLUS, expiresAt: '2026-11-30T00:00:00.000Z'}, NOW).status, 'free');
    assert.equal(interpretCache({...PLUS, active: false}, NOW).status, 'free');
    assert.equal(interpretCache(PLUS, NOW).source, 'cache');
    assert.deepEqual(bootEntitlement(null, NOW), UNKNOWN_ENTITLEMENT);
    assert.equal(FREE_ENTITLEMENT.status, 'free');
  });

  it('a cached entitlement older than 24 hours is stale; a fetched one never is', () => {
    const cached = interpretCache(PLUS, NOW);
    assert.equal(cacheIsStale(cached, NOW + STALE_CACHE_MS), false);
    assert.equal(cacheIsStale(cached, NOW + STALE_CACHE_MS + 1), true);
    assert.equal(cacheIsStale({...cached, checkedAt: null}, NOW), true);
    assert.equal(cacheIsStale(PLUS, NOW + 10 * STALE_CACHE_MS), false);
    assert.equal(STALE_CACHE_MS, 86_400_000);
  });

  it('a v1 per-uid grant becomes a provisional cache entry for that uid', () => {
    assert.deepEqual(entitlementFromV1({adsRemoved: true, expiresAt: null}, 'uid-a'), {
      ...FREE_ENTITLEMENT, active: true, status: 'plus', source: 'cache', appUserId: 'uid-a',
    });
    const lapsed = entitlementFromV1({adsRemoved: false, expiresAt: '2026-01-01T00:00:00.000Z'}, 'uid-a');
    assert.equal(lapsed.status, 'free');
    assert.equal(lapsed.expiresAt, '2026-01-01T00:00:00.000Z');
  });
});
