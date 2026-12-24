const assert = require('node:assert/strict');
const {afterEach, describe, it} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const ACTIVE = {
  request_date_ms: Date.parse('2026-12-23T00:00:00.000Z'),
  subscriber: {
    management_url: 'https://pay.rev.cat/manage/abc',
    entitlements: {remove_ads: {expires_date: '2099-01-01T00:00:00Z', product_identifier: 'remove_ads_monthly_web'}},
    subscriptions: {remove_ads_monthly_web: {store: 'rc_billing', expires_date: '2099-01-01T00:00:00Z', unsubscribe_detected_at: null, billing_issues_detected_at: null}},
    non_subscriptions: {},
  },
};
const FREE = {request_date_ms: ACTIVE.request_date_ms, subscriber: {management_url: null, entitlements: {}, subscriptions: {}, non_subscriptions: {}}};
const ACTIVE_ENTITLEMENT = {active: true, productId: 'remove_ads_monthly_web', store: 'rc_billing', expiresAt: '2099-01-01T00:00:00.000Z', willRenew: true, billingIssue: false, managementUrl: 'https://pay.rev.cat/manage/abc'};

function response(status, json) {
  return {status, json: async () => (typeof json === 'function' ? json() : json)};
}

function stubFetch(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({url, init});
    return answer(url, init);
  };
  return {calls, fetch};
}

const saved = {fetch: globalThis.fetch, location: globalThis.location};

afterEach(() => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
  delete process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY;
  delete process.env.EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY;
  globalThis.fetch = saved.fetch;
  if (saved.location === undefined) delete globalThis.location;
  else globalThis.location = saved.location;
});

describe('Android entitlement reader', () => {
  function android(answer, key = 'goog_public') {
    if (key !== null) process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = key;
    const stub = stubFetch(answer);
    globalThis.fetch = stub.fetch;
    const module = loadTs('src/features/monetization/platform/purchasesAdapter.ts');
    return {...stub, module, adapter: module.purchasesAdapter};
  }

  it('reads the signed-in account from the RevenueCat subscriber endpoint with the public key', async () => {
    const {calls, adapter} = android(() => response(200, ACTIVE));
    assert.equal(adapter.hasKey, true);
    assert.deepEqual(await adapter.identify('uid/a b'), {appUserId: 'uid/a b', entitlement: ACTIVE_ENTITLEMENT});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.revenuecat.com/v1/subscribers/uid%2Fa%20b');
    assert.equal(calls[0].init.method, 'GET');
    assert.deepEqual(calls[0].init.headers, {Authorization: 'Bearer goog_public', Accept: 'application/json', 'X-Platform': 'android'});
    assert.ok(calls[0].init.signal);
  });

  it('refresh and restore re-read the identified account, and nothing reads before sign-in', async () => {
    const answers = [FREE, ACTIVE, ACTIVE];
    const {calls, adapter} = android(() => response(200, answers.shift()));
    await assert.rejects(adapter.getCustomer(), (error) => error.code === 'configuration');
    await assert.rejects(adapter.restore(), (error) => error.code === 'configuration');
    assert.equal(calls.length, 0);
    assert.equal((await adapter.identify('uid-a')).entitlement.active, false);
    assert.deepEqual(await adapter.getCustomer(), {appUserId: 'uid-a', entitlement: ACTIVE_ENTITLEMENT});
    assert.deepEqual(await adapter.restore(), {appUserId: 'uid-a', entitlement: ACTIVE_ENTITLEMENT});
    assert.deepEqual(calls.map((call) => call.url), Array(3).fill('https://api.revenuecat.com/v1/subscribers/uid-a'));
  });

  it('the app never sells: no offers, and a purchase is refused without any request', async () => {
    const {calls, adapter} = android(() => response(200, ACTIVE));
    assert.deepEqual(await adapter.getOffers(), []);
    await assert.rejects(adapter.purchase('default:$rc_monthly'), (error) => error.code === 'not_allowed');
    assert.equal(calls.length, 0);
  });

  it('maps transport, status and body failures to purchase errors', async () => {
    const cases = [
      [() => Promise.reject(new TypeError('Network request failed')), {code: 'network', sdkCode: null}],
      [() => response(401, {}), {code: 'configuration', sdkCode: '401'}],
      [() => response(403, {}), {code: 'configuration', sdkCode: '403'}],
      [() => response(429, {}), {code: 'store', sdkCode: '429'}],
      [() => response(503, {}), {code: 'store', sdkCode: '503'}],
      [() => response(404, {}), {code: 'unknown', sdkCode: '404'}],
      [() => response(200, () => {
        throw new SyntaxError('Unexpected token');
      }), {code: 'unknown', sdkCode: null}],
      [() => response(200, {subscriber: null}), {code: 'unknown', sdkCode: null}],
    ];
    for (const [answer, expected] of cases) {
      const {adapter} = android(answer);
      await assert.rejects(adapter.identify('uid-a'), (error) => {
        assert.deepEqual(error, expected);
        return true;
      });
    }
  });

  it('gives up after the timeout as a network failure', async () => {
    const {module} = android(() => response(200, ACTIVE));
    const fetch = (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    await assert.rejects(
      module.readSubscriber('uid-a', {apiKey: 'goog_public', fetch, now: Date.now, timeoutMs: 5}),
      (error) => error.code === 'network',
    );
  });

  it('without a key it reports no key and never calls the network', async () => {
    const {calls, adapter} = android(() => response(200, ACTIVE), null);
    assert.equal(adapter.hasKey, false);
    await assert.rejects(adapter.identify('uid-a'), (error) => error.code === 'configuration');
    assert.equal(calls.length, 0);
  });
});

describe('web purchases adapter', () => {
  const LIVE = 'rcb_LiveKey';
  const SANDBOX = 'rcb_sb_TestKey';
  const OFFER = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};

  function web({key = LIVE, sandbox, hostname = 'yify.expo.app'} = {}) {
    if (key !== null) process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY = key;
    if (sandbox !== undefined) process.env.EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY = sandbox;
    globalThis.location = {hostname};
    const calls = [];
    let user = null;
    let active = false;
    const customerInfo = () => ({
      managementURL: active ? 'https://pay.rev.cat/manage/abc' : null,
      entitlements: {active: active ? {remove_ads: {productIdentifier: 'remove_ads_monthly_web', store: 'rc_billing', expirationDate: new Date('2099-01-01T00:00:00.000Z'), willRenew: true, billingIssueDetectedAt: null}} : {}},
    });
    const instance = {
      getAppUserId: () => user,
      getCustomerInfo: async () => customerInfo(),
      changeUser: async (uid) => {
        calls.push(['changeUser', uid]);
        user = uid;
        return customerInfo();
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
    const checkout = {
      loadOffers: async (client) => {
        calls.push(['loadOffers', client === instance]);
        return [OFFER];
      },
      purchaseOffer: async (client, id) => {
        calls.push(['purchaseOffer', id]);
        active = true;
        return customerInfo();
      },
    };
    const module = loadTs('src/features/monetization/platform/purchasesAdapter.web.ts', {'@revenuecat/purchases-js': sdk, './webCheckout.web': checkout});
    return {calls, adapter: module.purchasesAdapter};
  }

  it('identifies only a signed-in uid, with analytics collection off, and switches users in place', async () => {
    const {calls, adapter} = web();
    assert.equal(adapter.hasKey, true);
    await assert.rejects(adapter.getCustomer(), (error) => error.code === 'configuration');
    assert.deepEqual(await adapter.identify('uid-a'), {appUserId: 'uid-a', entitlement: {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null}});
    await adapter.identify('uid-a');
    await adapter.identify('uid-b');
    assert.deepEqual(calls, [
      ['configure', {apiKey: LIVE, appUserId: 'uid-a', flags: {collectAnalyticsEvents: false, autoCollectUTMAsMetadata: false}}],
      ['changeUser', 'uid-b'],
    ]);
  });

  it('the production key sells on the production host', async () => {
    const {calls, adapter} = web();
    await adapter.identify('uid-a');
    assert.deepEqual(await adapter.getOffers(), [OFFER]);
    const bought = await adapter.purchase(OFFER.id);
    assert.equal(bought.appUserId, 'uid-a');
    assert.equal(bought.entitlement.active, true);
    assert.equal(bought.entitlement.store, 'rc_billing');
    assert.deepEqual(calls.slice(1), [['loadOffers', true], ['purchaseOffer', OFFER.id]]);
  });

  it('the production key on a preview or local host shows no plans and refuses to charge', async () => {
    for (const hostname of ['yify--v2.expo.app', '127.0.0.1', 'localhost']) {
      const {calls, adapter} = web({hostname});
      await adapter.identify('uid-a');
      assert.deepEqual(await adapter.getOffers(), [], hostname);
      await assert.rejects(adapter.purchase(OFFER.id), (error) => error.code === 'not_allowed');
      assert.deepEqual(calls.map(([name]) => name), ['configure'], hostname);
    }
  });

  it('a sandbox key configures RevenueCat in sandbox and sells on a preview host', async () => {
    const {calls, adapter} = web({sandbox: SANDBOX, hostname: 'yify--v2.expo.app'});
    await adapter.identify('uid-a');
    assert.equal(calls[0][1].apiKey, SANDBOX);
    assert.deepEqual(await adapter.getOffers(), [OFFER]);
    assert.equal((await adapter.purchase(OFFER.id)).entitlement.active, true);
  });

  it('without a key the web reports no key and sells nothing', async () => {
    const {adapter} = web({key: null, hostname: 'yify.expo.app'});
    assert.equal(adapter.hasKey, false);
    assert.deepEqual(await adapter.getOffers(), []);
    await assert.rejects(adapter.purchase(OFFER.id), (error) => error.code === 'not_allowed');
  });
});
