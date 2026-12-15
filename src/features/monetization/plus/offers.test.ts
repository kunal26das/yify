import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {defaultOfferId, findOffer, MIN_SAVINGS_PERCENT, offersSavings, orderOffers, perMonthLabel, savingsPercent, selectedOfferId} from './offers';
import type {PlusOffer} from './plusMachine';

function offer(packageType: PlusOffer['packageType'], priceMicros: number, overrides: Partial<PlusOffer> = {}): PlusOffer {
  return {
    id: `default:$rc_${packageType}`,
    packageType,
    period: packageType === 'annual' ? 'P1Y' : 'P1M',
    priceLabel: packageType === 'annual' ? '$10.00' : '$1.00',
    pricePerMonthLabel: null,
    priceMicros,
    currencyCode: 'USD',
    ...overrides,
  };
}

const MONTHLY = offer('monthly', 1_000_000);
const ANNUAL = offer('annual', 10_000_000);

describe('offers (C1.8)', () => {
  it('lists monthly first and preselects it', () => {
    assert.deepEqual(orderOffers([ANNUAL, MONTHLY]).map((item) => item.packageType), ['monthly', 'annual']);
    assert.equal(defaultOfferId([ANNUAL, MONTHLY]), MONTHLY.id);
    assert.equal(defaultOfferId([ANNUAL]), ANNUAL.id);
    assert.equal(defaultOfferId([]), null);
  });

  it('keeps a valid choice and falls back to the default otherwise', () => {
    assert.equal(selectedOfferId([MONTHLY, ANNUAL], ANNUAL.id), ANNUAL.id);
    assert.equal(selectedOfferId([MONTHLY, ANNUAL], 'default:$rc_lifetime'), MONTHLY.id);
    assert.equal(selectedOfferId([MONTHLY, ANNUAL], null), MONTHLY.id);
    assert.equal(findOffer([MONTHLY, ANNUAL], 'annual'), ANNUAL);
    assert.equal(findOffer([MONTHLY], 'annual'), null);
  });

  it('today\'s prices save 17%, and the badge needs both offers in one currency and at least 5%', () => {
    assert.equal(savingsPercent(MONTHLY, ANNUAL), 17);
    assert.equal(offersSavings([MONTHLY, ANNUAL]), 17);
    assert.equal(savingsPercent(offer('monthly', 99_000_000, {currencyCode: 'INR'}), offer('annual', 990_000_000, {currencyCode: 'INR'})), 17);
    assert.equal(savingsPercent(MONTHLY, offer('annual', 10_000_000, {currencyCode: 'EUR'})), null);
    assert.equal(savingsPercent(MONTHLY, offer('annual', 11_500_000)), null);
    assert.equal(MIN_SAVINGS_PERCENT, 5);
    assert.equal(savingsPercent(MONTHLY, offer('annual', 11_400_000)), 5);
    assert.equal(savingsPercent(MONTHLY, null), null);
    assert.equal(offersSavings([MONTHLY]), null);
    assert.equal(savingsPercent(offer('monthly', 0), ANNUAL), null);
  });

  it('the yearly per-month label prefers the store label and otherwise formats a twelfth', () => {
    assert.equal(perMonthLabel(offer('annual', 10_000_000, {pricePerMonthLabel: '$0.83'})), '$0.83');
    assert.equal(perMonthLabel(ANNUAL, 'en-US'), '$0.83');
    assert.equal(perMonthLabel(MONTHLY), null);
    assert.equal(perMonthLabel(offer('annual', 0)), null);
  });
});
