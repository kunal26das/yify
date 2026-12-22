const assert = require('node:assert/strict');
const {afterEach, describe, it} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const ANON = '$RCAnonymousID:device';

function info(active, extra = {}) {
  return {
    managementURL: active ? 'https://play.google.com/store/account/subscriptions' : null,
    entitlements: {
      active: active ? {remove_ads: {productIdentifier: 'remove_ads_monthly:p1m', store: 'PLAY_STORE', expirationDate: '2099-01-01T00:00:00.000Z', willRenew: true, billingIssueDetectedAt: null, ...extra}} : {},
    },
  };
}

function pkg(identifier, price, extra = {}) {
  return {
    identifier,
    product: {
      priceString: `$${price.toFixed(2)}`,
      price,
      currencyCode: 'USD',
      pricePerMonthString: identifier === '$rc_annual' ? '$0.83' : null,
      defaultOption: {fullPricePhase: {price: {formatted: `$${price.toFixed(2)}`, amountMicros: Math.round(price * 1e6)}}},
      ...extra,
    },
  };
}

function fakeRevenueCat() {
  const calls = [];
  let appUserId = ANON;
  let customer = info(false);
  const listeners = [];
  const monthly = pkg('$rc_monthly', 1);
  const annual = pkg('$rc_annual', 10);
  const purchases = {
    setLogLevel: async (level) => calls.push(['setLogLevel', level]),
    configure: (options) => calls.push(['configure', options]),
    addCustomerInfoUpdateListener: (listener) => listeners.push(listener),
    getCustomerInfo: async () => customer,
    getAppUserID: async () => appUserId,
    isAnonymous: async () => appUserId.startsWith('$RCAnonymousID'),
    canMakePayments: async () => true,
    logIn: async (uid) => {
      calls.push(['logIn', uid]);
      appUserId = uid;
      return {customerInfo: customer, created: false};
    },
    logOut: async () => {
      calls.push(['logOut']);
      appUserId = ANON;
      return customer;
    },
    invalidateCustomerInfoCache: async () => calls.push(['invalidate']),
    getOfferings: async () => ({current: {identifier: 'default', monthly, annual}}),
    purchasePackage: async (chosen) => {
      calls.push(['purchasePackage', chosen.identifier]);
      customer = info(true);
      return {customerInfo: customer};
    },
    restorePurchases: async () => customer,
    setFirebaseAppInstanceID: async (id) => calls.push(['setFirebaseAppInstanceID', id]),
  };
  return {calls, listeners, purchases, module: {__esModule: true, default: purchases, LOG_LEVEL: {WARN: 'WARN'}}, setCustomer: (next) => {
    customer = next;
  }};
}

afterEach(() => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
  delete process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY;
  delete process.env.EXPO_PUBLIC_WEB_CHECKOUT;
});

describe('Android purchases adapter', () => {
  function adapter() {
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'goog_test';
    const rc = fakeRevenueCat();
    const module = loadTs('src/features/monetization/platform/purchasesAdapter.ts', {'react-native-purchases': rc.module});
    return {rc, module, adapter: module.purchasesAdapter};
  }

  it('configures once without device identifier collection and maps the customer', async () => {
    const {rc, adapter: purchases} = adapter();
    assert.equal(purchases.hasKey, true);
    await assert.rejects(purchases.canMakePayments(), (error) => error.code === 'configuration');
    assert.deepEqual(await purchases.configure(), {appUserId: ANON, anonymous: true, entitlement: {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null}});
    await purchases.configure();
    const configures = rc.calls.filter(([name]) => name === 'configure');
    assert.equal(configures.length, 1);
    assert.deepEqual(configures[0][1], {apiKey: 'goog_test', automaticDeviceIdentifierCollectionEnabled: false, diagnosticsEnabled: false, shouldShowInAppMessagesAutomatically: true});
    assert.equal(rc.listeners.length, 1);
  });

  it('maps entitlements, billing issues and the store', () => {
    const {module} = adapter();
    assert.deepEqual(module.entitlementOf(info(true, {billingIssueDetectedAt: '2026-11-30T00:00:00.000Z'})), {
      active: true, productId: 'remove_ads_monthly:p1m', store: 'play_store', expiresAt: '2099-01-01T00:00:00.000Z', willRenew: true, billingIssue: true, managementUrl: 'https://play.google.com/store/account/subscriptions',
    });
  });

  it('lists monthly then yearly with full-price micros and buys the stored package', async () => {
    const {rc, adapter: purchases} = adapter();
    await purchases.configure();
    const offers = await purchases.getOffers();
    assert.deepEqual(offers, [
      {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'},
      {id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000, currencyCode: 'USD'},
    ]);
    await assert.rejects(purchases.purchase('default:$rc_lifetime'), (error) => error.code === 'product_unavailable');
    const bought = await purchases.purchase('default:$rc_annual');
    assert.equal(bought.entitlement.active, true);
    assert.deepEqual(rc.calls.filter(([name]) => name === 'purchasePackage'), [['purchasePackage', '$rc_annual']]);
  });

  it('logs in only for a different user, logs out only an identified one and refreshes on demand', async () => {
    const {rc, adapter: purchases} = adapter();
    await purchases.configure();
    const first = await purchases.identify('uid-a');
    assert.equal(first.previous.appUserId, ANON);
    assert.equal(first.customer.appUserId, 'uid-a');
    await purchases.identify('uid-a');
    assert.deepEqual(rc.calls.filter(([name]) => name === 'logIn'), [['logIn', 'uid-a']]);
    await purchases.resetIdentity();
    await purchases.resetIdentity();
    assert.deepEqual(rc.calls.filter(([name]) => name === 'logOut'), [['logOut']]);
    await purchases.getCustomer(true);
    await purchases.getCustomer(false);
    assert.deepEqual(rc.calls.filter(([name]) => name === 'invalidate'), [['invalidate']]);
    await purchases.setAnalyticsInstanceId('instance-1');
    assert.deepEqual(rc.calls.at(-1), ['setFirebaseAppInstanceID', 'instance-1']);
  });

  it('without a key the app reports no key', () => {
    const rc = fakeRevenueCat();
    const {purchasesAdapter} = loadTs('src/features/monetization/platform/purchasesAdapter.ts', {'react-native-purchases': rc.module});
    assert.equal(purchasesAdapter.hasKey, false);
  });
});

describe('web purchases adapter', () => {
  function web() {
    process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY = 'rcb_test';
    const calls = [];
    let user = null;
    const instance = {
      getAppUserId: () => user,
      getCustomerInfo: async () => ({managementURL: null, entitlements: {active: {remove_ads: {productIdentifier: 'remove_ads_monthly', store: 'play_store', expirationDate: new Date('2099-01-01T00:00:00.000Z'), willRenew: false, billingIssueDetectedAt: null}}}}),
      changeUser: async (uid) => {
        calls.push(['changeUser', uid]);
        user = uid;
        return instance.getCustomerInfo();
      },
    };
    const sdk = {
      Purchases: {
        configure: (options) => {
          calls.push(['configure', options]);
          user = options.appUserId;
          return instance;
        },
      },
    };
    const module = loadTs('src/features/monetization/platform/purchasesAdapter.web.ts', {
      '@revenuecat/purchases-js': sdk,
      './webCheckout.web': {loadOffers: async () => [], purchaseOffer: async () => instance.getCustomerInfo()},
    });
    return {calls, adapter: module.purchasesAdapter};
  }

  it('never configures anonymously and identifies a signed-in uid with analytics collection off', async () => {
    const {calls, adapter} = web();
    assert.equal(adapter.platform, 'web');
    await assert.rejects(adapter.configure(), (error) => error.code === 'configuration');
    assert.equal(await adapter.canMakePayments(), false);
    const first = await adapter.identify('uid-a');
    assert.deepEqual(first.customer, {appUserId: 'uid-a', anonymous: false, entitlement: {active: true, productId: 'remove_ads_monthly', store: 'play_store', expiresAt: '2099-01-01T00:00:00.000Z', willRenew: false, billingIssue: false, managementUrl: null}});
    await adapter.identify('uid-a');
    await adapter.identify('uid-b');
    assert.deepEqual(calls, [
      ['configure', {apiKey: 'rcb_test', appUserId: 'uid-a', flags: {collectAnalyticsEvents: false, autoCollectUTMAsMetadata: false}}],
      ['changeUser', 'uid-b'],
    ]);
    assert.deepEqual(await adapter.getOffers(), []);
  });
});
