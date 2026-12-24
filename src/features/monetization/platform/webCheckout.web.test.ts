import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {CustomerInfo, Offering, Package, Purchases} from '@revenuecat/purchases-js';
import {OFFERING_PLACEMENT, loadOffers, purchaseOffer} from './webCheckout.web.ts';

function pkg(identifier: string, period: string | null, formattedPrice: string, amountMicros: number): Package {
  return {identifier, webBillingProduct: {normalPeriodDuration: period, currentPrice: {formattedPrice, amountMicros, currency: 'USD'}}} as unknown as Package;
}

const MONTHLY = pkg('$rc_monthly', 'P1M', '$1.00', 1_000_000);
const ANNUAL = pkg('$rc_annual', 'P1Y', '$10.00', 10_000_000);
const INFO = {managementURL: null, entitlements: {active: {}}} as unknown as CustomerInfo;

function offering(monthly: Package | null, annual: Package | null): Offering {
  return {identifier: 'default', monthly, annual} as unknown as Offering;
}

function client(answer: Offering | null, purchase: (rcPackage: Package) => Promise<{customerInfo: CustomerInfo}> = async () => ({customerInfo: INFO})) {
  const placements: string[] = [];
  const bought: Package[] = [];
  const instance = {
    getCurrentOfferingForPlacement: async (placement: string) => {
      placements.push(placement);
      return answer;
    },
    getOfferings: async () => assert.fail('the website sells the placement offering, not the whole offerings list'),
    purchase: async ({rcPackage}: {rcPackage: Package}) => {
      bought.push(rcPackage);
      return purchase(rcPackage);
    },
  } as unknown as Purchases;
  return {instance, placements, bought};
}

describe('website offering', () => {
  it('reads the offering v1 website sells, through its settings_supporter placement', async () => {
    assert.equal(OFFERING_PLACEMENT, 'settings_supporter');
    const {instance, placements} = client(offering(MONTHLY, ANNUAL));
    assert.deepEqual(await loadOffers(instance), [
      {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'},
      {id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: null, priceMicros: 10_000_000, currencyCode: 'USD'},
    ]);
    assert.deepEqual(placements, ['settings_supporter']);
  });

  it('lists only the plans the offering has for the web, and none without an offering', async () => {
    assert.deepEqual((await loadOffers(client(offering(MONTHLY, null)).instance)).map((offer) => offer.packageType), ['monthly']);
    assert.deepEqual(await loadOffers(client(offering(null, null)).instance), []);
    assert.deepEqual(await loadOffers(client(null).instance), []);
  });

  it('drops a package whose billing period does not match its slot', async () => {
    const offers = await loadOffers(client(offering(pkg('$rc_monthly', 'P1W', '$0.25', 250_000), pkg('$rc_annual', 'P1M', '$1.00', 1_000_000))).instance);
    assert.deepEqual(offers, []);
    const untimed = await loadOffers(client(offering(pkg('$rc_monthly', null, '$1.00', 1_000_000), null)).instance);
    assert.deepEqual(untimed.map((offer) => offer.period), ['P1M']);
  });

  it('buys the loaded package and returns the customer RevenueCat reports', async () => {
    const {instance, bought} = client(offering(MONTHLY, ANNUAL));
    await loadOffers(instance);
    assert.equal(await purchaseOffer(instance, 'default:$rc_annual'), INFO);
    assert.deepEqual(bought, [ANNUAL]);
  });

  it('refuses a plan that is no longer offered without opening checkout', async () => {
    const {instance, bought} = client(offering(MONTHLY, null));
    await loadOffers(instance);
    await assert.rejects(purchaseOffer(instance, 'default:$rc_annual'), (error) => {
      assert.deepEqual(error, {code: 'product_unavailable', sdkCode: null});
      return true;
    });
    const reloaded = client(null);
    await loadOffers(reloaded.instance);
    await assert.rejects(purchaseOffer(reloaded.instance, 'default:$rc_monthly'), (error: {code: string}) => error.code === 'product_unavailable');
    assert.deepEqual([...bought, ...reloaded.bought], []);
  });

  it('passes a checkout failure through for the controller to classify', async () => {
    const cancelled = Object.assign(new Error('closed'), {errorCode: 1});
    const {instance} = client(offering(MONTHLY, null), async () => Promise.reject(cancelled));
    await loadOffers(instance);
    await assert.rejects(purchaseOffer(instance, 'default:$rc_monthly'), (error) => error === cancelled);
  });
});
