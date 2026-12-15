const assert = require('node:assert/strict');
const {test} = require('node:test');
const {loadTypeScript} = require('./helpers/load-typescript.cjs');
const {privacyFixture} = require('./helpers/privacy-fixture.cjs');

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return {promise, resolve, reject};
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
const account = (uid) => ({uid, name: uid, email: null, photoUrl: null});
const customer = (removed = false, extra = {}) => ({
    entitlements: {active: removed ? {remove_ads: {
        expirationDate: '2027-01-01T00:00:00Z', willRenew: true, billingIssueDetectedAt: null,
    }} : {}},
    managementURL: null,
    ...extra,
});
const offering = (identifier = 'default', packageId = '$rc_monthly') => ({
    identifier,
    availablePackages: [{
        identifier: packageId,
        product: {
            title: 'Supporter', priceString: '$2.99', productCategory: 'SUBSCRIPTION', subscriptionPeriod: 'P1M',
        },
        presentedOfferingContext: {offeringIdentifier: identifier, placementIdentifier: 'settings_supporter'},
    }],
});

function fixture(t, options = {}) {
    t.mock.timers.enable({apis: ['setTimeout']});
    const previousKey = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'test-configured-key';
    t.after(() => {
        if (previousKey === undefined) delete process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
        else process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = previousKey;
    });
    let sdkUid = options.uid ?? '$RCAnonymousID:initial';
    let anonymousSequence = 0;
    const infos = new Map(options.infos ?? []);
    const calls = [];
    const listeners = [];
    const foreground = [];
    const cache = new Map(options.cache ?? []);
    const currentInfo = () => infos.get(sdkUid) ?? customer(false);
    const defaultOffering = offering();
    const sdk = {
        setLogLevel: () => {},
        configure: async config => { calls.push(['configure', config]); await options.configure?.(); },
        getAppUserID: async () => options.getAppUserID ? options.getAppUserID(sdkUid) : sdkUid,
        isAnonymous: async () => sdkUid.startsWith('$RCAnonymousID:'),
        addCustomerInfoUpdateListener: (listener) => { listeners.push(listener); },
        logIn: async (uid) => {
            calls.push(['login', uid]);
            const result = await options.login?.(uid);
            sdkUid = uid;
            return {customerInfo: result ?? currentInfo()};
        },
        logOut: async () => {
            calls.push(['logout', sdkUid]);
            sdkUid = `$RCAnonymousID:logout-${++anonymousSequence}`;
            return currentInfo();
        },
        getCustomerInfo: async () => {
            calls.push(['customer', sdkUid]);
            return options.getCustomerInfo ? options.getCustomerInfo(sdkUid) : currentInfo();
        },
        canMakePayments: async () => options.canMakePayments ? options.canMakePayments() : true,
        invalidateCustomerInfoCache: async () => { calls.push(['invalidate']); },
        getCurrentOfferingForPlacement: async (placement) => {
            calls.push(['offers', sdkUid, placement]);
            return options.offerings ? options.offerings(placement, sdkUid) : defaultOffering;
        },
        trackCustomPaywallImpression: async (data) => { calls.push(['impression', sdkUid, data]); },
        purchasePackage: async (pkg) => {
            calls.push(['purchase', sdkUid, pkg]);
            return options.purchase ? options.purchase(pkg, sdkUid) : {customerInfo: customer(true)};
        },
        restorePurchases: async () => {
            calls.push(['restore', sdkUid]);
            return options.restore ? options.restore(sdkUid) : customer(true);
        },
        setFirebaseAppInstanceID: async (id) => {
            calls.push(['analytics-id', sdkUid, id]);
            await options.linkAnalytics?.();
        },
        ENTITLEMENT_VERIFICATION_MODE: {DISABLED: 'DISABLED', INFORMATIONAL: 'INFORMATIONAL'},
        PURCHASES_ERROR_CODE: {
            PURCHASE_CANCELLED_ERROR: 'cancelled', PRODUCT_ALREADY_PURCHASED_ERROR: 'already', PAYMENT_PENDING_ERROR: 'pending',
            PURCHASE_NOT_ALLOWED_ERROR: '3', PURCHASE_INVALID_ERROR: '4', NETWORK_ERROR: '10', OFFLINE_CONNECTION_ERROR: '35',
            CONFIGURATION_ERROR: '23', STORE_PROBLEM_ERROR: '2', UNKNOWN_ERROR: '0', TEST_STORE_SIMULATED_PURCHASE_ERROR: '42',
        },
    };
    const {RevenueCatPurchaseRepositoryImpl} = loadTypeScript('data/repositories/RevenueCatPurchaseRepositoryImpl.ts', {
        'react-native': {Platform: {OS: 'android'}},
        'react-native-purchases': {
            __esModule: true, default: sdk, LOG_LEVEL: {WARN: 'WARN'}, PRODUCT_CATEGORY: {SUBSCRIPTION: 'SUBSCRIPTION'},
        },
        '../datasources/platform/ForegroundWatcher': {watchForeground: (listener) => { foreground.push(listener); }},
        '../datasources/analytics/FirebaseAnalyticsSink': {
            getAnalyticsInstanceId: async () => options.analyticsInstanceId ? options.analyticsInstanceId() : 'analytics-id',
        },
    });
    const repository = new RevenueCatPurchaseRepositoryImpl({
        trackEvent: (...args) => { calls.push(['analytics', ...args]); },
        setUserProperty: (...args) => { calls.push(['property', ...args]); },
    }, {
        getString: (key) => cache.get(key), set: (key, value) => cache.set(key, value), delete: (key) => cache.delete(key),
    }, options.diagnostics, () => options.country ?? null, options.privacy ?? privacyFixture(true));
    return {repository, calls, listeners, foreground, infos, cache, defaultOffering,
        uid: () => sdkUid,
        setUid: uid => { sdkUid = uid; },
        ready: async (uid = null) => {
            await Promise.all([repository.init(), repository.identify(uid == null ? null : account(uid))]);
        },
    };
}

test('unresolved and anonymous native customers cannot start checkout but retain offer and restore access', async t => {
    const f = fixture(t);
    await f.repository.init();
    assert.equal(await f.repository.purchase('unresolved'), false);
    await f.ready();
    const offer = f.repository.getState().offers[0];
    assert.ok(offer);
    assert.equal(await f.repository.purchase(offer.id), false);
    assert.equal(f.repository.getState().purchasing, null);
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
    assert.equal(f.calls.some(([name, event]) => name === 'analytics' && event === 'remove_ads_purchase_start'), false);
    assert.equal(await f.repository.restore(), true);
    assert.equal(f.calls.filter(([name]) => name === 'restore').length, 1);
});

for (const uid of ['', '   ']) {
    test(`native checkout rejects a blank account UID of length ${uid.length}`, async t => {
        const f = fixture(t);
        await f.ready(uid);
        const offer = f.repository.getState().offers[0];
        assert.ok(offer);
        assert.equal(await f.repository.purchase(offer.id), false);
        assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
    });
}

test('native checkout checks the actual SDK customer and rejects an unexpected identity', async t => {
    const f = fixture(t);
    await f.ready('account-a');
    const offer = f.repository.getState().offers[0];
    f.setUid('$RCAnonymousID:unexpected');
    assert.equal(await f.repository.purchase(offer.id), false);
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
    assert.equal(f.repository.getState().purchasing, null);
    f.setUid('account-a');
    assert.equal(await f.repository.purchase(offer.id), true);
});

for (const next of [null, 'account-b']) {
    test(`native checkout queued before ${next ? 'an account switch' : 'sign-out'} never opens billing`, async t => {
        const pending = deferred();
        const f = fixture(t, {offerings: placement => placement === 'post_ad_supporter' ? pending.promise : offering()});
        await f.ready('account-a');
        const offer = f.repository.getState().offers[0];
        const loading = f.repository.getOffers('post_ad_supporter');
        await flush();
        const purchase = f.repository.purchase(offer.id);
        const identifying = f.repository.identify(next ? account(next) : null);
        pending.resolve(offering());
        await Promise.all([loading, identifying]);
        assert.equal(await purchase, false);
        assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
        assert.equal(f.repository.getState().purchasing, null);
    });
}

test('native sign-out during the last SDK identity read prevents checkout', async t => {
    let pending;
    const f = fixture(t, {getAppUserID: uid => pending ? pending.promise : uid});
    await f.ready('account-a');
    pending = deferred();
    const purchase = f.repository.purchase(f.repository.getState().offers[0].id);
    await flush();
    const identifying = f.repository.identify(null);
    const lastRead = pending;
    pending = undefined;
    lastRead.resolve('account-a');
    await identifying;
    assert.equal(await purchase, false);
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
});

test('failed native identification cannot purchase with the prior anonymous offer', async t => {
    const f = fixture(t, {login: async () => { throw Error('unavailable'); }});
    await f.ready();
    const offer = f.repository.getState().offers[0];
    await f.repository.identify(account('account-a'));
    assert.equal(await f.repository.purchase(offer.id), false);
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
});

test('configuration is shared and entitlement readiness waits for the initial auth identity', async (t) => {
    const {repository, calls, listeners, foreground} = fixture(t, {cache: [['ads_removed', 'true']]});
    const first = repository.init();
    assert.equal(repository.init(), first);
    await first;
    assert.equal(repository.getState().ready, false);
    assert.equal(repository.getState().adsRemoved, false);
    await repository.identify(null);
    assert.equal(repository.getState().ready, true);
    assert.equal(calls.filter(([name]) => name === 'configure').length, 1);
    assert.equal(calls.filter(([name]) => name === 'logout').length, 0);
    assert.equal(listeners.length, 1);
    assert.equal(foreground.length, 1);
});

test('customer-fetch retries do not reconfigure or register duplicate listeners', async (t) => {
    let attempts = 0;
    const f = fixture(t, {getCustomerInfo: async () => {
        if (++attempts === 1) throw new Error('offline');
        return customer(true);
    }});
    await f.ready();
    assert.equal(f.repository.getState().ready, false);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.equal(f.calls.filter(([name]) => name === 'configure').length, 1);
    assert.equal(f.listeners.length, 1);
    assert.equal(f.foreground.length, 1);
    t.mock.timers.tick(300000);
    await flush();
    assert.equal(attempts, 2);
});

test('missing or rejected Firebase analytics IDs retry on later refresh without hiding entitlements', async (t) => {
    let instanceId = null;
    let linkAttempts = 0;
    const f = fixture(t, {
        analyticsInstanceId: () => instanceId,
        linkAnalytics: async () => { if (++linkAttempts === 1) throw new Error('temporarily unavailable'); },
    });
    await f.ready();
    assert.equal(f.repository.getState().ready, true);
    assert.equal(linkAttempts, 0);
    instanceId = 'analytics-id';
    f.foreground[0]();
    await flush();
    assert.equal(f.repository.getState().ready, true);
    assert.equal(linkAttempts, 1);
    f.foreground[0]();
    await flush();
    assert.equal(linkAttempts, 2);
    f.foreground[0]();
    await flush();
    assert.equal(linkAttempts, 2);
});

test('failed account identification retries without another AccountLink identity event or automatic restore', async (t) => {
    let attempts = 0;
    const f = fixture(t, {login: async () => {
        if (++attempts === 1) throw new Error('offline');
        return customer(false);
    }});
    await f.ready('account-a');
    assert.equal(f.repository.getState().ready, false);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.uid(), 'account-a');
    assert.equal(attempts, 2);
    assert.equal(f.calls.filter(([name]) => name === 'restore').length, 0);
    await f.repository.identify(account('account-a'));
    assert.equal(attempts, 2);
});

test('latest account wins an in-flight login without exposing an intermediate entitlement', async (t) => {
    const loginA = deferred();
    const f = fixture(t, {login: (uid) => uid === 'account-a' ? loginA.promise : customer(false)});
    await f.ready();
    const seen = [];
    f.repository.subscribe(() => seen.push({...f.repository.getState()}));
    const first = f.repository.identify(account('account-a'));
    await flush();
    const second = f.repository.identify(account('account-b'));
    assert.equal(f.repository.getState().ready, false);
    loginA.resolve(customer(true));
    await Promise.all([first, second]);
    assert.equal(f.uid(), 'account-b');
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.repository.getState().adsRemoved, false);
    assert.equal(seen.some((state) => state.ready && state.adsRemoved), false);
    assert.equal(f.cache.get('ads_removed:v2:account-a'), undefined);
});

test('signed-out customers receive a fresh anonymous identity and never another account cache', async (t) => {
    const f = fixture(t, {uid: 'account-a', infos: [['account-a', customer(true)]], cache: [
        ['ads_removed', 'true'], ['ads_removed:v2:account-a', 'true'],
    ]});
    await f.ready('account-a');
    assert.equal(f.repository.getState().adsRemoved, true);
    const signingOut = f.repository.identify(null);
    assert.equal(f.repository.getState().ready, false);
    assert.equal(f.repository.getState().adsRemoved, false);
    await signingOut;
    assert.match(f.uid(), /^\$RCAnonymousID:logout-/);
    assert.equal(f.repository.getState().adsRemoved, false);
    assert.equal(JSON.parse(f.cache.get('ads_removed:v2:account-a')).adsRemoved, true);
    assert.deepEqual(JSON.parse(f.cache.get(`ads_removed:v2:${encodeURIComponent(f.uid())}`)), {
        adsRemoved: false, expiresAt: null,
    });
    await f.repository.identify(null);
    assert.equal(f.calls.filter(([name]) => name === 'logout').length, 1);
});

test('concurrent purchase taps share one native purchase and block a conflicting restore', async (t) => {
    const pendingPurchase = deferred();
    const f = fixture(t, {purchase: () => pendingPurchase.promise});
    await f.ready('account-a');
    const offer = f.repository.getState().offers[0];
    const first = f.repository.purchase(offer.id);
    assert.equal(f.repository.purchase(offer.id), first);
    assert.equal(await f.repository.restore(), false);
    await flush();
    assert.equal(f.calls.filter(([name]) => name === 'purchase').length, 1);
    assert.equal(f.repository.getState().purchasing, offer.id);
    pendingPurchase.resolve({customerInfo: customer(true)});
    assert.equal(await first, true);
    assert.equal(f.repository.getState().purchasing, null);
    assert.equal(f.repository.getState().adsRemoved, true);
});

test('identity changes wait for a native purchase and cannot receive its entitlement', async (t) => {
    const pendingPurchase = deferred();
    const f = fixture(t, {purchase: () => pendingPurchase.promise});
    await f.ready('account-a');
    const purchase = f.repository.purchase(f.repository.getState().offers[0].id);
    await flush();
    const change = f.repository.identify(account('account-b'));
    await flush();
    assert.equal(f.uid(), 'account-a');
    assert.equal(f.repository.getState().ready, false);
    pendingPurchase.resolve({customerInfo: customer(true)});
    assert.equal(await purchase, false);
    await change;
    assert.equal(f.uid(), 'account-b');
    assert.equal(f.repository.getState().adsRemoved, false);
    assert.deepEqual(f.calls.filter(([name]) => ['purchase', 'login'].includes(name)).map((c) => c.slice(0, 2)), [
        ['login', 'account-a'], ['purchase', 'account-a'], ['login', 'account-b'],
    ]);
});

test('explicit restores are single-flight and report progress without automatic login restores', async (t) => {
    const pendingRestore = deferred();
    const f = fixture(t, {restore: () => pendingRestore.promise});
    await f.ready('account-a');
    assert.equal(f.calls.some(([name]) => name === 'restore'), false);
    const first = f.repository.restore();
    assert.equal(f.repository.restore(), first);
    assert.equal(f.repository.getState().restoring, true);
    assert.equal(await f.repository.purchase(f.repository.getState().offers[0].id), false);
    pendingRestore.resolve(customer(true));
    assert.equal(await first, true);
    assert.equal(f.repository.getState().restoring, false);
    assert.equal(f.calls.filter(([name]) => name === 'restore').length, 1);
});

test('purchase cancellation and pending payment retain their actionable failure reason', async (t) => {
    let error = {code: 'pending'};
    const f = fixture(t, {purchase: async () => { throw error; }});
    await f.ready('account-a');
    const offerId = f.repository.getState().offers[0].id;
    assert.equal(await f.repository.purchase(offerId), false);
    assert.equal(f.repository.getState().failure, 'pending');
    error = {userCancelled: true};
    assert.equal(await f.repository.purchase(offerId), false);
    assert.equal(f.repository.getState().failure, 'cancelled');
    assert.equal(f.repository.getState().purchasing, null);
});

test('unsolicited listener data cannot overwrite the current customer and foreground refreshes entitlement', async (t) => {
    const f = fixture(t, {uid: 'account-b'});
    await f.ready('account-b');
    f.listeners[0](customer(true));
    await flush();
    assert.equal(f.repository.getState().adsRemoved, false);
    f.infos.set('account-b', customer(true));
    f.foreground[0]();
    await flush();
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.equal(f.calls.filter(([name]) => name === 'restore').length, 0);
});

test('explicit refresh invalidates the SDK cache once and preserves verified access if refresh fails', async (t) => {
    let fail = false;
    const f = fixture(t, {getCustomerInfo: async () => {
        if (fail) throw new Error('offline');
        return customer(true);
    }});
    await f.ready();
    fail = true;
    const first = f.repository.refresh();
    assert.equal(f.repository.refresh(), first);
    assert.equal(f.repository.getState().refreshing, true);
    assert.equal(await first, false);
    assert.equal(f.repository.getState().refreshing, false);
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.equal(f.calls.filter(([name]) => name === 'invalidate').length, 1);
    fail = false;
    assert.equal(await f.repository.refresh(), true);
});

test('customer changes arriving after the snapshot during offerings loading are refreshed before completion', async (t) => {
    const pendingOffers = deferred();
    let holdOffers = false;
    const f = fixture(t, {offerings: () => holdOffers ? pendingOffers.promise : offering()});
    await f.ready();
    holdOffers = true;
    const refresh = f.repository.refresh();
    await flush();
    f.infos.set(f.uid(), customer(true));
    f.listeners[0](customer(true));
    holdOffers = false;
    pendingOffers.resolve(offering());
    await refresh;
    assert.equal(f.repository.getState().adsRemoved, true);
    const reads = f.calls.filter(([name]) => name === 'customer').length;
    f.listeners[0](customer(true));
    await flush();
    assert.equal(f.calls.filter(([name]) => name === 'customer').length, reads);
});

test('subscription management, expiry, renewal, and billing issue follow current customer info', async (t) => {
    const f = fixture(t, {infos: [['account-a', customer(true, {
        managementURL: 'https://play.google.com/store/account/subscriptions',
        entitlements: {active: {remove_ads: {
            expirationDate: '2027-02-01T00:00:00Z', willRenew: false, billingIssueDetectedAt: '2027-01-01T00:00:00Z',
        }}},
    })]]});
    await f.ready('account-a');
    const state = f.repository.getState();
    assert.equal(state.managementURL, 'https://play.google.com/store/account/subscriptions');
    assert.equal(state.expiresAt, '2027-02-01T00:00:00Z');
    assert.equal(state.willRenew, false);
    assert.equal(state.billingIssue, true);
    const change = f.repository.identify(account('account-b'));
    assert.equal(f.repository.getState().managementURL, null);
    assert.equal(f.repository.getState().expiresAt, null);
    assert.equal(f.repository.getState().billingIssue, false);
    await change;
});

test('lapsed subscription metadata is preserved without granting access', async (t) => {
    const f = fixture(t, {getCustomerInfo: async () => customer(false, {
        entitlements: {active: {}, all: {remove_ads: {
            expirationDate: '2000-01-01T00:00:00Z', willRenew: false, billingIssueDetectedAt: '1999-12-30T00:00:00Z',
        }}},
    })});
    await f.ready();
    assert.equal(f.repository.getState().adsRemoved, false);
    assert.equal(f.repository.getState().expiresAt, '2000-01-01T00:00:00Z');
    assert.equal(f.repository.getState().billingIssue, true);
});

test('offline caches are scoped, expiry aware, and do not trust old booleans', async (t) => {
    const pending = deferred();
    const f = fixture(t, {getCustomerInfo: () => pending.promise, cache: [
        ['ads_removed', 'true'],
        ['ads_removed:v2:expired', JSON.stringify({adsRemoved: true, expiresAt: '2000-01-01T00:00:00Z'})],
        ['ads_removed:v2:valid', JSON.stringify({adsRemoved: true, expiresAt: '2999-01-01T00:00:00Z'})],
        ['ads_removed:v2:lifetime', JSON.stringify({adsRemoved: true, expiresAt: null})],
        ['ads_removed:v2:legacy', 'true'],
    ]});
    const expired = f.repository.identify(account('expired'));
    assert.equal(f.repository.getState().adsRemoved, false);
    const valid = f.repository.identify(account('valid'));
    assert.equal(f.repository.getState().adsRemoved, true);
    const lifetime = f.repository.identify(account('lifetime'));
    assert.equal(f.repository.getState().adsRemoved, true);
    const legacy = f.repository.identify(account('legacy'));
    assert.equal(f.repository.getState().adsRemoved, false);
    assert.equal(f.repository.getState().ready, false);
    pending.resolve(customer(false));
    await Promise.all([expired, valid, lifetime, legacy]);
});

test('targeted offerings preserve period, package, placement, and actual impression context', async (t) => {
    const settings = offering('settings-offering');
    const afterAd = offering('after-ad-offering');
    const f = fixture(t, {offerings: (placement) => placement === 'settings_supporter' ? settings : afterAd});
    await f.ready('account-a');
    const settingsOffer = f.repository.getState().offers[0];
    const [adOffer] = await f.repository.getOffers('post_ad_supporter');
    assert.notEqual(settingsOffer.id, adOffer.id);
    assert.equal(adOffer.offeringId, 'after-ad-offering');
    assert.equal(adOffer.placement, 'post_ad_supporter');
    assert.equal(adOffer.billingPeriod, 'P1M');
    assert.equal(adOffer.priceLabel, '$2.99');
    f.repository.trackPaywallImpression(adOffer.id);
    await flush();
    assert.equal(f.calls.find(([name]) => name === 'impression')[2].offering, afterAd);
    assert.equal(f.calls.find(([name]) => name === 'impression')[2].paywallId, 'post_ad_supporter');
    await f.repository.purchase(adOffer.id);
    assert.equal(f.calls.find(([name]) => name === 'purchase')[2], afterAd.availablePackages[0]);
});

for (const placement of ['journal_insights', 'watchlist_supporter', 'home_supporter', 'supporter_page']) {
test(`${placement} uses the configured native supporter offering and keeps distinct checkout and impression attribution`, async t => {
    const settings = offering('configured-supporter');
    const f = fixture(t, {country: 'in', offerings: placement => placement === 'settings_supporter' ? settings : null});
    await f.ready('account-a');
    const settingsOffers = f.repository.getState().offers;
    const [offer] = await f.repository.getOffers(placement);
    assert.equal(offer.placement, placement);
    assert.equal(offer.offeringId, settings.identifier);
    assert.equal(offer.billingPeriod, 'P1M');
    assert.equal(offer.priceLabel, settingsOffers[0].priceLabel);
    assert.notEqual(offer.id, settingsOffers[0].id);
    assert.deepEqual(f.repository.getState().offers, settingsOffers);
    assert.deepEqual(f.calls.filter(([name]) => name === 'offers').map(call => call[2]),
        ['settings_supporter', 'settings_supporter']);
    f.repository.trackPaywallImpression(offer.id);
    assert.equal(await f.repository.purchase(offer.id), true);
    assert.deepEqual(f.calls.find(([name]) => name === 'impression')[2], {offering: settings, paywallId: placement});
    assert.equal(f.calls.find(([name]) => name === 'purchase')[2], settings.availablePackages[0]);
    const events = f.calls.filter(([name, event]) => name === 'analytics' && event.startsWith('remove_ads_purchase'));
    assert.deepEqual(events.map(call => call[1]), ['remove_ads_purchase_start', 'remove_ads_purchase_done']);
    assert.equal(events.every(call => call[2].placement === placement && call[2].plan_kind === 'monthly'), true);
    assert.doesNotMatch(JSON.stringify(events), /price|currency|revenue|transaction|account-a/);
});

test(`${placement} native offers respect targeting exclusion and invalidate previously loaded packages`, async t => {
    let excluded = false;
    const f = fixture(t, {offerings: placement => placement === 'settings_supporter' && !excluded ? offering() : null});
    await f.ready('account-a');
    const [offer] = await f.repository.getOffers(placement);
    excluded = true;
    assert.deepEqual(await f.repository.getOffers(placement), []);
    f.repository.trackPaywallImpression(offer.id);
    assert.equal(await f.repository.purchase(offer.id), false);
    assert.equal(f.calls.some(([name]) => name === 'purchase' || name === 'impression'), false);
    assert.equal(f.calls.filter(([name]) => name === 'offers').every(call => call[2] === 'settings_supporter'), true);
});
}

test('explicit targeting exclusion removes old packages and never falls back to the default offering', async (t) => {
    let excluded = false;
    const f = fixture(t, {offerings: () => excluded ? null : offering()});
    await f.ready();
    const staleOffer = f.repository.getState().offers[0];
    excluded = true;
    assert.deepEqual(await f.repository.getOffers('settings_supporter'), []);
    assert.deepEqual(f.repository.getState().offers, []);
    assert.equal(await f.repository.purchase(staleOffer.id), false);
    f.repository.trackPaywallImpression(staleOffer.id);
    await flush();
    assert.equal(f.calls.some(([name]) => name === 'impression'), false);
});

test('an old account dialog cannot buy or record an impression for identical new-account package names', async (t) => {
    const f = fixture(t);
    await f.ready('account-a');
    const oldOffer = f.repository.getState().offers[0];
    await f.repository.identify(account('account-b'));
    const currentOffer = f.repository.getState().offers[0];
    assert.notEqual(oldOffer.id, currentOffer.id);
    assert.equal(await f.repository.purchase(oldOffer.id), false);
    f.repository.trackPaywallImpression(oldOffer.id);
    await flush();
    assert.equal(f.calls.some(([name]) => name === 'purchase' || name === 'impression'), false);
});

test('a purchase queued behind targeting exclusion cannot use the removed package', async (t) => {
    const pendingOffers = deferred();
    let refreshOffers = false;
    const f = fixture(t, {offerings: () => refreshOffers ? pendingOffers.promise : offering()});
    await f.ready('account-a');
    const oldOffer = f.repository.getState().offers[0];
    refreshOffers = true;
    const offers = f.repository.getOffers('settings_supporter');
    await flush();
    const purchase = f.repository.purchase(oldOffer.id);
    pendingOffers.resolve(null);
    assert.deepEqual(await offers, []);
    assert.equal(await purchase, false);
    assert.equal(f.repository.getState().purchasing, null);
    assert.equal(f.repository.getState().failure, 'offer_unavailable');
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
});

test('Android prices describe the regular default option period and prepaid renewal accurately', async (t) => {
    const prepaid = offering('prepaid');
    Object.assign(prepaid.availablePackages[0].product, {
        priceString: '$0.00', subscriptionPeriod: 'P1W',
        defaultOption: {
            isPrepaid: true,
            fullPricePhase: {price: {formatted: '$12.99'}, billingPeriod: {iso8601: 'P3M'}},
        },
    });
    const f = fixture(t, {offerings: () => prepaid});
    await f.ready();
    const offer = f.repository.getState().offers[0];
    assert.equal(offer.priceLabel, '$12.99');
    assert.equal(offer.billingPeriod, 'P3M');
    assert.equal(offer.recurring, true);
    assert.equal(offer.autoRenewing, false);
});

test('late targeted offers from an old account cannot replace new account packages', async (t) => {
    const pendingOffers = deferred();
    const f = fixture(t, {offerings: (placement, uid) =>
        placement === 'post_ad_supporter' && uid === 'account-a' ? pendingOffers.promise : offering(uid)});
    await f.ready('account-a');
    const first = f.repository.getOffers('post_ad_supporter');
    assert.equal(f.repository.getOffers('post_ad_supporter'), first);
    await flush();
    const change = f.repository.identify(account('account-b'));
    pendingOffers.resolve(offering('stale-a'));
    assert.deepEqual(await first, []);
    await change;
    const [fresh] = await f.repository.getOffers('post_ad_supporter');
    assert.equal(fresh.offeringId, 'account-b');
});

test('offerings failures use increasing retry delays without repeatedly configuring the SDK', async (t) => {
    let attempts = 0;
    const f = fixture(t, {offerings: async () => {
        attempts += 1;
        throw new Error('offerings offline');
    }});
    await f.ready();
    assert.equal(attempts, 1);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(attempts, 2);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(attempts, 2);
    t.mock.timers.tick(10000);
    await flush();
    assert.equal(attempts, 3);
    assert.equal(f.calls.filter(([name]) => name === 'configure').length, 1);
});

function diagnosticRecorder() {
    const operations = [];
    const diagnostics = {
        start(operation, attributes) {
            const entry = {operation, attributes};
            operations.push(entry);
            return {
                finish(outcome = 'ok', attributes) { Object.assign(entry, {outcome, finishAttributes: attributes}); },
                fail(error, attributes) { Object.assign(entry, {outcome: 'error', error, finishAttributes: attributes}); },
            };
        },
        event(operation, attributes) { operations.push({operation, attributes}); },
        capture(error, operation, attributes) { operations.push({operation, error, attributes}); },
    };
    return {diagnostics, operations};
}

test('purchase diagnostics preserve coalescing and classify pending, cancelled and already-owned outcomes', async (t) => {
    const {diagnostics, operations} = diagnosticRecorder();
    let failure = {code: 'cancelled'};
    const result = deferred();
    const f = fixture(t, {diagnostics, purchase: async () => { await result.promise; throw failure; }});
    await f.ready('account-a');
    const id = f.repository.getState().offers[0].id;
    const first = f.repository.purchase(id);
    assert.equal(f.repository.purchase(id), first);
    result.resolve();
    assert.equal(await first, false);
    failure = {code: 'pending'};
    assert.equal(await f.repository.purchase(id), false);
    failure = {code: 'already'};
    assert.equal(await f.repository.purchase(id), false);
    assert.deepEqual(operations.filter(e => e.operation === 'purchases.purchase').map(e => e.outcome),
        ['cancelled', 'pending', 'skipped']);
    assert.equal(operations.some(e => e.error), false);
});

test('native purchase and restore diagnostics retain errors once without account or package metadata', async (t) => {
    const {diagnostics, operations} = diagnosticRecorder();
    const failure = Object.assign(new Error('private purchase response'), {code: 'private-customer-123'});
    const f = fixture(t, {diagnostics, purchase: async () => { throw failure; }, restore: async () => customer(false)});
    await f.ready('private-account-123');
    await f.repository.purchase(f.repository.getState().offers[0].id);
    assert.equal(await f.repository.restore(), false);
    const failures = operations.filter(e => e.error);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].error, failure);
    assert.equal(failures[0].finishAttributes.error_code, 'unknown');
    assert.equal(operations.find(e => e.operation === 'purchases.restore').outcome, 'empty');
    const metadata = JSON.stringify(operations.map(({error, ...entry}) => entry));
    assert.doesNotMatch(metadata, /private|customerInfo|package_id|offeringId|\$rc_monthly/);
});

test('native offerings diagnostics capture a swallowed sync failure at its owning boundary only', async (t) => {
    const {diagnostics, operations} = diagnosticRecorder();
    const failure = new Error('private offering payload');
    const f = fixture(t, {diagnostics, offerings: async () => { throw failure; }});
    await f.ready();
    assert.deepEqual(operations.filter(e => e.error).map(e => [e.operation, e.error]), [['purchases.offerings', failure]]);
    assert.equal(operations.find(e => e.operation === 'purchases.sync').outcome, 'error');
    assert.equal(f.repository.getState().ready, true);
});

test('unsupported device billing skips offering requests without retrying or losing a verified entitlement', async t => {
    const {diagnostics, operations} = diagnosticRecorder();
    let supported = false;
    const f = fixture(t, {diagnostics, canMakePayments: () => supported, infos: [['account-a', customer(true)]]});
    await f.ready('account-a');
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.deepEqual(f.repository.getState().offers, []);
    assert.equal(f.calls.some(([name]) => name === 'offers'), false);
    assert.equal(operations.find(entry => entry.operation === 'purchases.offerings').outcome, 'unavailable');
    assert.equal(operations.some(entry => entry.error), false);
    const customerCalls = f.calls.filter(([name]) => name === 'customer').length;
    t.mock.timers.tick(300000);
    await flush();
    assert.equal(f.calls.filter(([name]) => name === 'customer').length, customerCalls);
    supported = true;
    f.foreground[0]();
    await flush();
    assert.equal(f.repository.getState().offers.length, 1);
    assert.equal(f.repository.getState().adsRemoved, true);
});

test('billing becoming unavailable after the capability check clears stale packages and stops automatic retries', async t => {
    const {diagnostics, operations} = diagnosticRecorder();
    let restricted = false;
    const f = fixture(t, {diagnostics, offerings: () => {
        if (restricted) throw Object.assign(new Error('Billing unavailable'), {code: '3'});
        return offering();
    }});
    await f.ready('account-a');
    const oldId = f.repository.getState().offers[0].id;
    restricted = true;
    await f.repository.refresh();
    assert.deepEqual(f.repository.getState().offers, []);
    assert.equal(await f.repository.purchase(oldId), false);
    assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
    assert.equal(operations.some(entry => entry.error), false);
    const attempts = f.calls.filter(([name]) => name === 'offers').length;
    t.mock.timers.tick(300000);
    await flush();
    assert.equal(f.calls.filter(([name]) => name === 'offers').length, attempts);
    restricted = false;
    await f.repository.refresh();
    assert.equal(f.repository.getState().offers.length, 1);
});

test('temporary customer network failures retain verified access and recover through the existing backoff', async t => {
    const {diagnostics, operations} = diagnosticRecorder();
    let offline = false;
    const f = fixture(t, {diagnostics, getCustomerInfo: () => {
        if (offline) throw Object.assign(new Error('No connection'), {code: '10'});
        return customer(true);
    }});
    await f.ready();
    offline = true;
    await f.repository.refresh();
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.equal(operations.some(entry => entry.error), false);
    assert.equal(operations.filter(entry => entry.operation === 'purchases.sync').at(-1).outcome, 'unavailable');
    offline = false;
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(f.repository.getState().ready, true);
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.equal(operations.filter(entry => entry.operation === 'purchases.sync').at(-1).outcome, 'ok');
});

for (const [code, diagnosticCode] of [['23', 'configuration'], ['4', 'purchase_invalid']]) {
    test(`${diagnosticCode} clears stale offers without repeatedly retrying a permanent failure`, async t => {
        const {diagnostics, operations} = diagnosticRecorder();
        let unavailable = false;
        const failure = Object.assign(new Error('Permanent store failure'), {code});
        const f = fixture(t, {diagnostics, infos: [['account-a', customer(true)]], offerings: () => {
            if (unavailable) throw failure;
            return offering();
        }});
        await f.ready('account-a');
        const oldId = f.repository.getState().offers[0].id;
        unavailable = true;
        await f.repository.refresh();
        assert.deepEqual(f.repository.getState().offers, []);
        assert.equal(f.repository.getState().adsRemoved, true);
        assert.equal(await f.repository.purchase(oldId), false);
        assert.equal(f.calls.some(([name]) => name === 'purchase'), false);
        assert.deepEqual(operations.filter(entry => entry.error).map(entry => [entry.operation, entry.error]),
            [['purchases.offerings', failure]]);
        assert.deepEqual(operations.find(entry => entry.error).finishAttributes,
            {stage: 'offering_fetch', error_code: diagnosticCode, purchases_error_code: Number(code)});
        const attempts = f.calls.filter(([name]) => name === 'offers').length;
        t.mock.timers.tick(300000);
        await flush();
        assert.equal(f.calls.filter(([name]) => name === 'offers').length, attempts);
        unavailable = false;
        await f.repository.refresh();
        assert.equal(f.repository.getState().offers.length, 1);
    });

    test(`initial ${diagnosticCode} failure remains observable and recovers on foreground refresh`, async t => {
        const {diagnostics, operations} = diagnosticRecorder();
        let unavailable = true;
        const f = fixture(t, {diagnostics, offerings: () => {
            if (unavailable) throw {code};
            return offering();
        }});
        await f.ready();
        assert.equal(f.repository.getState().ready, true);
        assert.deepEqual(f.repository.getState().offers, []);
        t.mock.timers.tick(300000);
        await flush();
        assert.equal(f.calls.filter(([name]) => name === 'offers').length, 1);
        assert.equal(operations.filter(entry => entry.error).length, 1);
        unavailable = false;
        f.foreground[0]();
        await flush();
        assert.equal(f.repository.getState().offers.length, 1);
    });
}

test('an invalid offering request cancels an existing transient retry and recovers on manual plan reload', async t => {
    const {diagnostics, operations} = diagnosticRecorder();
    let code = '10';
    const f = fixture(t, {diagnostics, infos: [['account-a', customer(true)]], offerings: () => {
        if (code) throw Object.assign(new Error('Store failure'), {code});
        return offering();
    }});
    await f.ready('account-a');
    code = '4';
    assert.deepEqual(await f.repository.getOffers('settings_supporter'), []);
    const attempts = f.calls.filter(([name]) => name === 'offers').length;
    assert.equal(attempts, 2);
    t.mock.timers.tick(300000);
    await flush();
    assert.equal(f.calls.filter(([name]) => name === 'offers').length, attempts);
    assert.equal(f.repository.getState().adsRemoved, true);
    assert.deepEqual(operations.filter(entry => entry.error).map(entry => entry.finishAttributes),
        [{stage: 'offering_fetch', error_code: 'purchase_invalid', purchases_error_code: 4}]);
    code = null;
    assert.equal((await f.repository.getOffers('settings_supporter')).length, 1);
    assert.equal(f.repository.getState().adsRemoved, true);
});

for (const previousOfferingsFailure of [false, true]) {
    test(`manual plan failure preserves customer recovery with prior offerings retry ${previousOfferingsFailure}`, async t => {
        let customerUnavailable = false;
        let offeringCode = null;
        let managementURL = null;
        const f = fixture(t, {getCustomerInfo: () => {
            if (customerUnavailable) throw Object.assign(new Error('No connection'), {code: '10'});
            return customer(true, {managementURL});
        }, offerings: () => {
            if (offeringCode) throw Object.assign(new Error('Store failure'), {code: offeringCode});
            return offering();
        }});
        await f.ready();
        if (previousOfferingsFailure) {
            offeringCode = '10';
            await f.repository.refresh();
        }
        customerUnavailable = true;
        await f.repository.refresh();
        offeringCode = '4';
        assert.deepEqual(await f.repository.getOffers('settings_supporter'), []);
        assert.equal(f.repository.getState().adsRemoved, true);
        const customerCalls = f.calls.filter(([name]) => name === 'customer').length;
        customerUnavailable = false;
        managementURL = 'https://play.google.com/store/account/subscriptions';
        t.mock.timers.tick(4999);
        await flush();
        assert.equal(f.calls.filter(([name]) => name === 'customer').length, customerCalls);
        t.mock.timers.tick(1);
        await flush();
        assert.equal(f.calls.filter(([name]) => name === 'customer').length, customerCalls + 1);
        assert.equal(f.repository.getState().managementURL, managementURL);
        assert.equal(f.repository.getState().adsRemoved, true);
        assert.deepEqual(f.repository.getState().offers, []);
        t.mock.timers.tick(300000);
        await flush();
        assert.equal(f.calls.filter(([name]) => name === 'customer').length, customerCalls + 1);
    });
}

test('native checkout emits one attributed non-revenue funnel per coalesced attempt and no renewal on refresh', async t => {
    const pending = deferred();
    const f = fixture(t, {country: 'IN', purchase: () => pending.promise});
    await f.ready('private-account');
    const [offer] = await f.repository.getOffers('post_ad_supporter');
    const first = f.repository.purchase(offer.id);
    const second = f.repository.purchase(offer.id);
    pending.resolve({customerInfo: customer(true)});
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    await f.repository.refresh();
    await f.repository.restore();
    const events = f.calls.filter(([kind, name]) => kind === 'analytics' && name.startsWith('remove_ads_purchase'));
    assert.deepEqual(events.map(([, name]) => name), ['remove_ads_purchase_start', 'remove_ads_purchase_done']);
    for (const [, , params] of events) {
        assert.equal(params.placement, 'post_ad_supporter');
        assert.equal(params.app_platform, 'android');
        assert.equal(params.viewing_country, 'IN');
        assert.equal(params.plan_kind, 'monthly');
    }
    assert.doesNotMatch(JSON.stringify(events), /private|package_id|price|currency|revenue|transaction|renewal/);
});

for (const stage of ['billing_check', 'offering_fetch']) {
    test(`store failures identify ${stage}, retain verified access and recover on the existing retry`, async t => {
        const {diagnostics, operations} = diagnosticRecorder();
        let blocked = true;
        let billingChecks = 0;
        const failure = Object.assign(new Error('private SDK response'), {code: '2',
            underlyingErrorMessage: 'private customer billing response 6',
            userInfo: {code: 2, underlyingErrorCode: 6, email: 'private@example.test'}});
        const f = fixture(t, {diagnostics, infos: [['private-account', customer(true)]],
            canMakePayments: () => {
                billingChecks++;
                if (blocked && stage === 'billing_check') throw failure;
                return true;
            }, offerings: () => {
                if (blocked && stage === 'offering_fetch') throw failure;
                return offering();
            }});
        await f.ready('private-account');
        const errors = operations.filter(entry => entry.error);
        assert.equal(errors.length, 1);
        assert.equal(errors[0].operation, 'purchases.offerings');
        assert.equal(errors[0].error, failure);
        assert.deepEqual(errors[0].finishAttributes, {stage, error_code: 'store_problem', purchases_error_code: 2});
        assert.equal(f.repository.getState().ready, true);
        assert.equal(f.repository.getState().adsRemoved, true);
        assert.equal(f.calls.filter(([name]) => name === 'offers').length, stage === 'billing_check' ? 0 : 1);
        assert.doesNotMatch(JSON.stringify(operations.map(({error, ...entry}) => entry)), /private|userInfo|underlying|email/);
        t.mock.timers.tick(4999);
        await flush();
        assert.equal(billingChecks, 1);
        blocked = false;
        t.mock.timers.tick(1);
        await flush();
        assert.equal(billingChecks, 2);
        assert.equal(f.repository.getState().offers.length, 1);
        assert.equal(f.repository.getState().adsRemoved, true);
        assert.equal(operations.filter(entry => entry.error).length, 1);
    });
}

for (const code of ['private-account', '27', '36', '99', '02', '2.0', 2, null, undefined, {toString() { throw new Error('private'); }}]) {
    test(`offering diagnostics reject undocumented or malformed SDK code ${typeof code}:${typeof code === 'object' ? 'object' : code}`, async t => {
        const {diagnostics, operations} = diagnosticRecorder();
        const failure = Object.assign(new Error('private SDK response'), {code});
        Object.defineProperties(failure, {
            userInfo: {get() { throw new Error('SDK details must never be read'); }},
            underlyingErrorMessage: {get() { throw new Error('SDK details must never be read'); }},
        });
        const f = fixture(t, {diagnostics, offerings: () => { throw failure; }});
        await f.ready();
        assert.deepEqual(operations.find(entry => entry.error).finishAttributes, {stage: 'offering_fetch', error_code: 'unknown'});
    });
}

test('hostile SDK code getters retain the original failure and stage without interrupting retry setup', async t => {
    const {diagnostics, operations} = diagnosticRecorder();
    const failure = Object.defineProperty(new Error('private'), 'code', {get() { throw new Error('private'); }});
    let attempts = 0;
    const f = fixture(t, {diagnostics, canMakePayments: () => { attempts++; throw failure; }});
    await f.ready();
    assert.equal(operations.find(entry => entry.error).error, failure);
    assert.deepEqual(operations.find(entry => entry.error).finishAttributes, {stage: 'billing_check', error_code: 'unknown'});
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(attempts, 2);
});

test('refusing optional analytics preserves purchasing and clears any prior Firebase linkage', async t => {
    const privacy = privacyFixture(false);
    let idReads = 0;
    const f = fixture(t, {privacy, analyticsInstanceId: () => { idReads++; return 'private-installation'; }});
    await f.ready('customer');
    assert.equal(f.repository.getState().ready, true);
    assert.equal(idReads, 0);
    const associations = f.calls.filter(([kind]) => kind === 'analytics-id');
    assert.ok(associations.length > 0);
    assert.ok(associations.every(([, , id]) => id === null));
    assert.deepEqual(associations.at(-1), ['analytics-id', 'customer', null]);
    const offer = f.repository.getState().offers[0].id;
    f.repository.trackPaywallImpression(offer);
    await flush();
    assert.equal(f.calls.some(([kind]) => kind === 'impression'), false);
    assert.equal(await f.repository.purchase(offer), true);
    assert.equal(f.calls.some(([kind]) => kind === 'purchase'), true);
});

test('changing privacy preferences relinks and clears RevenueCat without changing purchase identity', async t => {
    const privacy = privacyFixture(false);
    const f = fixture(t, {privacy});
    await f.ready('customer');
    privacy.updateChoices({analytics: true});
    await flush();
    assert.deepEqual(f.calls.filter(([kind]) => kind === 'analytics-id').at(-1), ['analytics-id', 'customer', 'analytics-id']);
    privacy.updateChoices({analytics: false});
    await flush();
    assert.deepEqual(f.calls.filter(([kind]) => kind === 'analytics-id').at(-1), ['analytics-id', 'customer', null]);
    assert.equal(f.uid(), 'customer');
    assert.equal(f.calls.filter(([kind]) => kind === 'configure').length, 1);
});

test('withdrawal during Firebase ID lookup cannot add a stale RevenueCat association', async t => {
    const privacy = privacyFixture(true);
    const lookup = deferred();
    const f = fixture(t, {privacy, analyticsInstanceId: () => lookup.promise});
    const ready = f.ready('customer');
    await flush();
    privacy.updateChoices({analytics: false});
    lookup.resolve('private-installation');
    await ready;
    await flush();
    const links = f.calls.filter(([kind]) => kind === 'analytics-id');
    assert.ok(links.length > 0);
    assert.ok(links.every(([, , id]) => id === null));
    assert.equal(f.repository.getState().ready, true);
});

test('withdrawal during a RevenueCat ID write removes the association before queued work continues', async t => {
    const privacy = privacyFixture(true);
    const writing = deferred();
    let writes = 0;
    const f = fixture(t, {privacy, linkAnalytics: async () => { if (++writes === 1) await writing.promise; }});
    const ready = f.ready('customer');
    await flush();
    privacy.updateChoices({analytics: false});
    writing.resolve();
    await ready;
    await flush();
    assert.deepEqual(f.calls.filter(([kind]) => kind === 'analytics-id').at(-1), ['analytics-id', 'customer', null]);
});

test('native RevenueCat disables automatic identifier collection and clears a prior association before customer lookup fails', async t => {
    const privacy = privacyFixture(false);
    const f = fixture(t, {privacy, uid: 'customer', getCustomerInfo: async () => { throw Error('offline'); }});
    await f.ready('customer');
    const configured = f.calls.find(([kind]) => kind === 'configure')[1];
    assert.equal(configured.automaticDeviceIdentifierCollectionEnabled, false);
    const clear = f.calls.findIndex(([kind, , id]) => kind === 'analytics-id' && id === null);
    const lookup = f.calls.findIndex(([kind]) => kind === 'customer');
    assert.ok(clear >= 0 && clear < lookup);
});

test('native RevenueCat keeps entitlement verification disabled so the SDK default cannot discard cached customer info', async t => {
    const f = fixture(t, {uid: 'customer'});
    await f.ready('customer');
    const configured = f.calls.find(([kind]) => kind === 'configure')[1];
    assert.equal(configured.entitlementVerificationMode, 'DISABLED');
});

test('installed RevenueCat bridge sends the configured verification mode to native setup and otherwise leaves the native default', () => {
    const setups = [];
    const native = {setupPurchases: (...args) => { setups.push(args); }, setLogHandler: () => {}};
    const {default: sdk} = loadTypeScript('node_modules/react-native-purchases/dist/purchases.js', {
        'react-native': {
            NativeModules: {RNPurchases: native},
            NativeEventEmitter: class { addListener() {} },
            Platform: {OS: 'android'},
        },
        './utils/environment': {shouldUseBrowserMode: () => false},
        './browser/nativeModule': {},
    });
    const base = {apiKey: 'key', automaticDeviceIdentifierCollectionEnabled: false};
    sdk.configure({...base, entitlementVerificationMode: sdk.ENTITLEMENT_VERIFICATION_MODE.DISABLED});
    sdk.configure(base);
    assert.equal(setups.length, 2);
    assert.equal(setups[0][0], 'key');
    assert.equal(setups[0][9], 'DISABLED');
    assert.equal(setups[1][9], undefined);
});

test('RevenueCat unlink failures do not prevent essential customer access or purchases', async t => {
    const privacy = privacyFixture(false);
    const f = fixture(t, {privacy, linkAnalytics: async () => { throw Error('unlink unavailable'); }});
    await f.ready('customer');
    assert.equal(f.repository.getState().ready, true);
    const offer = f.repository.getState().offers[0].id;
    assert.equal(await f.repository.purchase(offer), true);
});

test('withdrawing analytics clears RevenueCat while an existing customer refresh is still pending', async t => {
    const privacy = privacyFixture(true);
    const lookup = deferred();
    let delayLookup = false;
    const f = fixture(t, {privacy, getCustomerInfo: async () => delayLookup ? lookup.promise : customer(true)});
    await f.ready('customer');
    delayLookup = true;
    const refresh = f.repository.refresh();
    await flush();
    privacy.updateChoices({analytics: false});
    await flush();
    assert.deepEqual(f.calls.filter(([kind]) => kind === 'analytics-id').at(-1), ['analytics-id', 'customer', null]);
    lookup.resolve(customer(true));
    await refresh;
    await flush();
    assert.equal(f.repository.getState().ready, true);
});

test('explicit native refresh cannot confirm access for an account that changed during verification', async t => {
    const pending = deferred();
    let hold = false;
    const f = fixture(t, {getCustomerInfo: () => hold ? pending.promise : customer(true)});
    await f.ready('account-a');
    hold = true;
    const refresh = f.repository.refresh();
    await flush();
    const changed = f.repository.identify(account('account-b'));
    hold = false;
    pending.resolve(customer(true));
    assert.equal(await refresh, false);
    await changed;
    assert.equal(await f.repository.refresh(), true);
});

for (const reason of ['pending', 'not_granted']) {
    test(`native ${reason} payment survives empty and failed restore until verified access arrives`, async t => {
        let restoration = deferred();
        let granted = false;
        const f = fixture(t, {
            purchase: async () => {
                if (reason === 'pending') throw {code: 'pending'};
                return {customerInfo: customer(false)};
            },
            restore: () => restoration.promise,
            getCustomerInfo: async () => customer(granted),
        });
        await f.ready('A');
        await f.repository.purchase(f.repository.getState().offers[0].id);
        assert.equal(f.repository.getState().failure, reason);
        const failed = f.repository.restore();
        assert.equal(f.repository.getState().failure, reason);
        restoration.reject(new Error('offline'));
        assert.equal(await failed, false);
        assert.equal(f.repository.getState().failure, reason);
        restoration = deferred();
        const empty = f.repository.restore();
        restoration.resolve(customer(false));
        assert.equal(await empty, false);
        assert.equal(f.repository.getState().failure, reason);
        assert.equal(f.repository.getState().restoring, false);
        granted = true;
        assert.equal(await f.repository.refresh(), true);
        assert.equal(f.repository.getState().adsRemoved, true);
        assert.equal(f.repository.getState().failure, null);
    });
}

test('native unresolved restore cannot transfer its failure to another account', async t => {
    const restoration = deferred();
    const f = fixture(t, {purchase: async () => {throw {code: 'pending'};}, restore: () => restoration.promise});
    await f.ready('A');
    await f.repository.purchase(f.repository.getState().offers[0].id);
    const restoring = f.repository.restore();
    await flush();
    const identifying = f.repository.identify(account('B'));
    restoration.reject(new Error('offline'));
    await Promise.all([restoring, identifying]);
    assert.equal(f.uid(), 'B');
    assert.equal(f.repository.getState().failure, null);
    assert.equal(f.repository.getState().adsRemoved, false);
});
