import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {isPurchaseError, normalizePurchaseError, purchaseError, purchaseOutcome} from './purchaseErrors';

describe('purchase errors (C1.6)', () => {
  it('maps Android PURCHASES_ERROR_CODE strings', () => {
    const table: [string, string][] = [
      ['1', 'cancelled'], ['20', 'pending'], ['6', 'already_owned'], ['7', 'already_owned'], ['13', 'already_owned'],
      ['3', 'not_allowed'], ['5', 'product_unavailable'], ['10', 'network'], ['35', 'network'], ['2', 'store'],
      ['23', 'configuration'], ['11', 'configuration'], ['16', 'unknown'], ['99', 'unknown'],
    ];
    for (const [sdkCode, code] of table) {
      assert.deepEqual(normalizePurchaseError({code: sdkCode, message: 'x'}), {code, sdkCode});
    }
    assert.deepEqual(normalizePurchaseError({code: '4', userCancelled: true}), {code: 'cancelled', sdkCode: '4'});
  });

  it('maps web ErrorCode numbers', () => {
    const table: [number, string][] = [
      [1, 'cancelled'], [20, 'pending'], [6, 'already_owned'], [7, 'already_owned'], [3, 'not_allowed'],
      [5, 'product_unavailable'], [10, 'network'], [2, 'store'], [23, 'configuration'], [11, 'configuration'], [0, 'unknown'], [12, 'unknown'],
    ];
    for (const [errorCode, code] of table) {
      assert.deepEqual(normalizePurchaseError({errorCode, name: 'PurchasesError'}), {code, sdkCode: String(errorCode)});
    }
  });

  it('anything else is unknown, and normalised errors pass through', () => {
    assert.deepEqual(normalizePurchaseError(new Error('boom')), {code: 'unknown', sdkCode: null});
    assert.deepEqual(normalizePurchaseError(null), {code: 'unknown', sdkCode: null});
    assert.deepEqual(normalizePurchaseError('nope'), {code: 'unknown', sdkCode: null});
    assert.deepEqual(normalizePurchaseError({code: 'E_UNKNOWN'}), {code: 'unknown', sdkCode: null});
    const own = purchaseError('configuration');
    assert.equal(isPurchaseError(own), true);
    assert.deepEqual(normalizePurchaseError(own), {code: 'configuration', sdkCode: null});
    assert.equal(isPurchaseError({code: '1'}), false);
  });

  it('expected failures become metric outcomes and only unknown is an error', () => {
    assert.equal(purchaseOutcome(purchaseError('cancelled', '1'), true), 'cancelled');
    assert.equal(purchaseOutcome(purchaseError('network', '10'), true), 'network');
    assert.equal(purchaseOutcome(purchaseError('network', '10'), false), 'offline');
    assert.equal(purchaseOutcome(purchaseError('store', '2'), true), 'store');
    assert.equal(purchaseOutcome(purchaseError('configuration', '23'), true), 'configuration');
    for (const code of ['pending', 'already_owned', 'not_allowed', 'product_unavailable'] as const) {
      assert.equal(purchaseOutcome(purchaseError(code), true), 'blocked');
    }
    assert.equal(purchaseOutcome(purchaseError('unknown'), true), 'unknown');
    assert.equal(purchaseOutcome(purchaseError('unknown'), false), 'offline');
  });
});
