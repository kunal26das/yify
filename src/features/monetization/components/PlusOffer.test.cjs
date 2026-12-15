const assert = require('node:assert/strict');
const {describe, it} = require('node:test');
const {React, createKit, findByProp, hosts, press, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const ANON = '$RCAnonymousID:device';
const MONTHLY = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000};

const kit = createKit();
const machine = kit.load('src/features/monetization/plus/plusMachine.ts');
const {APP_NAME, PLUS_NAME} = kit.load('src/core/config/app.ts');
const {PLUS_COPY, PLAY_LISTING_URL} = kit.load('src/features/monetization/plus/copy.ts');
const {paywallModel} = kit.load('src/features/monetization/plus/usePaywall.ts', {
  './plusRuntime': {plusController: () => assert.fail('the view test never reaches the runtime')},
  '@/features/account/public/session': {signIn: async () => false},
  '@/core/platform/openUrl': {openUrl: async () => true},
  '@/core/platform/telemetry/events': {track: () => undefined},
});
const opened = [];
const {PlusOfferView} = kit.load('src/features/monetization/components/PlusOffer.tsx', {
  '../plus/usePaywall': {usePaywall: () => assert.fail('the view test renders PlusOfferView')},
  '../platform/links': {linkProps: (url) => ({onPress: () => opened.push(url)})},
});

function entitlement(active, extra = {}) {
  return active
    ? {active: true, productId: 'remove_ads_monthly:p1m', store: 'play_store', expiresAt: '2027-01-15T00:00:00.000Z', willRenew: true, billingIssue: false, managementUrl: null, ...extra}
    : {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null};
}

function customer(appUserId, active = false, extra = {}) {
  return {appUserId, anonymous: appUserId.startsWith('$RCAnonymousID'), entitlement: entitlement(active, extra)};
}

function play(state, events) {
  return events.reduce((current, event) => machine.reducePlus(current, event).state, state);
}

function storeState({uid = null, active = false, extra = {}, offers = [MONTHLY, ANNUAL]} = {}) {
  const booted = play(machine.initialPlusState('store'), [{type: 'AUTH_CHANGED', uid}, {type: 'BOOT', now: NOW, cache: null, support: 'supported'}]);
  const id = uid ?? ANON;
  return play(booted, [
    {type: 'CONFIGURED', customer: customer(id, active, extra), now: NOW},
    {type: 'OFFERS_REQUESTED'},
    {type: 'OFFERS_LOADED', revision: booted.identity.revision, offers},
  ]);
}

function webState(mode, uid = null, active = false) {
  const signedIn = play(machine.initialPlusState(mode), [{type: 'BOOT', now: NOW, cache: null, support: 'supported'}, {type: 'AUTH_CHANGED', uid}]);
  if (uid === null) return signedIn;
  const identifying = play(signedIn, [{type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]);
  return play(identifying, [{type: 'IDENTITY_SYNCED', revision: identifying.identity.revision, previous: null, customer: customer(uid, active), now: NOW}]);
}

function actions() {
  return {
    select: spy(), purchase: spy(), restore: spy(), refresh: spy(), retryOffers: spy(), openManage: spy(), openPlay: spy(), signIn: spy(),
  };
}

function show(state, {placement = 'plus_route', container = 'sheet', chosen = null} = {}) {
  const paywall = {...paywallModel({state, mode: state.mode, placement, chosen, now: NOW, locale: 'en-US'}), ...actions()};
  const view = render(React.createElement(PlusOfferView, {paywall, container}));
  return {view, paywall, shown: texts(view.root)};
}

function button(root, label) {
  const found = hosts(root, 'Pressable').filter((node) => texts(node).includes(label));
  assert.equal(found.length, 1, label);
  return found[0];
}

function glyphs(root) {
  return hosts(root, 'Glyph').map((node) => node.props.name);
}

describe('PlusOfferView on Android (B4.12)', () => {
  it('a signed-out free user sees the benefits, monthly preselected, the CTA, the disclosure and restore to this device', () => {
    const {view, paywall, shown} = show(storeState());
    assert.equal(findByProp(view.root, 'role', 'heading').length, 0);
    assert.ok(shown.includes(PLUS_COPY.subtitle));
    const benefits = findByProp(view.root, 'role', 'listitem').map((node) => texts(node)[0]);
    assert.deepEqual(benefits, [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes']);
    assert.deepEqual(glyphs(view.root).slice(0, 5), ['workspace_premium', 'workspace_premium', 'playlist_add_check', 'trending_up', 'palette']);
    const group = findByProp(view.root, 'role', 'radiogroup');
    assert.equal(group.length, 1);
    assert.equal(group[0].props['aria-label'], 'Plans');
    const radios = findByProp(view.root, 'role', 'radio');
    assert.deepEqual(radios.map((node) => [node.props['aria-label'], node.props['aria-checked']]), [
      ['Monthly · $1.00 / month', true],
      ['Yearly · $10.00 / year ($0.83 / month), Save 17%', false],
    ]);
    assert.ok(shown.includes('Save 17%'));
    press(radios[1]);
    assert.deepEqual(paywall.select.calls, [[ANNUAL.id]]);
    const cta = button(view.root, 'Subscribe for $1.00 / month');
    assert.equal(cta.props.disabled, false);
    press(cta);
    assert.equal(paywall.purchase.calls.length, 1);
    assert.ok(shown.includes(PLUS_COPY.disclosure));
    assert.ok(shown.includes('No account needed. Sign in later to use Plus on the web too.'));
    assert.ok(shown.includes('Restoring moves Plus to this device.'));
    press(button(view.root, 'Restore purchases'));
    assert.equal(paywall.restore.calls.length, 1);
    press(button(view.root, 'Terms'));
    press(button(view.root, 'Privacy policy'));
    assert.equal(opened.length, 2);
    assert.ok(opened.every((url) => url.startsWith('https://yify.expo.app/')));
  });

  it('the page shows the title under the top app bar heading and the placement leads the benefits', () => {
    const {view, shown} = show(storeState(), {container: 'page', placement: 'list_limit'});
    assert.equal(findByProp(view.root, 'role', 'heading').length, 0);
    assert.ok(shown.includes(PLUS_NAME));
    assert.equal(texts(findByProp(view.root, 'role', 'listitem')[0])[0], 'Unlimited lists');
  });

  it('a chosen yearly plan moves the check and the CTA price', () => {
    const {view} = show(storeState(), {chosen: ANNUAL.id});
    assert.deepEqual(findByProp(view.root, 'role', 'radio').map((node) => node.props['aria-checked']), [false, true]);
    button(view.root, 'Subscribe for $10.00 / year');
  });

  it('a signed-in user restores to the account and sees no signed-out note', () => {
    const {shown} = show(storeState({uid: 'uid-a'}));
    assert.ok(shown.includes("Restoring moves Plus to the account you're signed in with."));
    assert.equal(shown.includes(PLUS_COPY.androidSignedOutNote), false);
  });

  it('a pending payment disables the CTA and the plans, says so and still allows restore', () => {
    const base = storeState();
    const pending = play(base, [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: base.identity.revision, error: {code: 'pending', sdkCode: '20'}},
    ]);
    assert.equal(pending.flow.kind, 'pending');
    const {view, shown} = show(pending);
    assert.equal(button(view.root, 'Subscribe for $1.00 / month').props.disabled, true);
    assert.ok(findByProp(view.root, 'role', 'radio').every((node) => node.props.disabled === true));
    assert.ok(shown.includes(PLUS_COPY.messages.pending));
    assert.equal(findByProp(view.root, 'role', 'alert').length, 0);
    assert.equal(button(view.root, 'Restore purchases').props.disabled, false);
  });

  it('a purchase in flight shows the CTA loading', () => {
    const purchasing = play(storeState(), [{type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}]);
    const {view} = show(purchasing);
    const cta = button(view.root, 'Subscribe for $1.00 / month');
    assert.equal(cta.props['aria-busy'], true);
    assert.equal(cta.props.disabled, true);
  });

  it('failures are announced as alerts', () => {
    const base = storeState();
    const failed = play(base, [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
      {type: 'PURCHASE_FAILED', revision: base.identity.revision, error: {code: 'network', sdkCode: '10'}},
    ]);
    const {view} = show(failed);
    const alerts = findByProp(view.root, 'role', 'alert');
    assert.equal(alerts.length, 1);
    assert.deepEqual(texts(alerts[0]), [PLUS_COPY.messages.purchase_failed]);
  });

  it('plans that fail to load offer Try again; loading plans show placeholders', () => {
    const configured = play(machine.initialPlusState('store'), [
      {type: 'BOOT', now: NOW, cache: null, support: 'supported'},
      {type: 'CONFIGURED', customer: customer(ANON), now: NOW},
      {type: 'OFFERS_REQUESTED'},
    ]);
    const loading = show(configured);
    assert.equal(findByProp(loading.view.root, 'role', 'radiogroup').length, 0);
    assert.equal(loading.shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(loading.shown.includes(PLUS_COPY.disclosure), false);
    const failed = play(configured, [{type: 'OFFERS_FAILED', revision: 0, error: {code: 'store', sdkCode: '2'}}]);
    const {view, paywall, shown} = show(failed);
    assert.ok(shown.includes(PLUS_COPY.plansUnavailable));
    press(button(view.root, 'Try again'));
    assert.equal(paywall.retryOffers.calls.length, 1);
  });

  it('no billing on the device shows the alert and no CTA', () => {
    const unavailable = play(storeState(), [{type: 'BILLING_UNAVAILABLE'}]);
    const {view, shown} = show(unavailable);
    assert.deepEqual(texts(findByProp(view.root, 'role', 'alert')[0]), [PLUS_COPY.messages.billing_unavailable]);
    assert.equal(shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(shown.includes(PLUS_COPY.disclosure), false);
    assert.equal(shown.includes(PLUS_COPY.androidSignedOutNote), false);
    assert.equal(button(view.root, 'Restore purchases').props.disabled, true);
    const noKey = play(machine.initialPlusState('store'), [{type: 'BOOT', now: NOW, cache: null, support: 'no_key'}]);
    const keyless = show(noKey);
    assert.ok(keyless.shown.includes(PLUS_COPY.plansUnavailable));
    assert.equal(keyless.shown.includes(PLUS_COPY.disclosure), false);
  });

  it('a member sees the status line, checked benefits, their plan and Manage', () => {
    const {view, paywall, shown} = show(storeState({active: true}));
    assert.ok(shown.includes('Plus is active. Renews on Jan 15, 2027.'));
    assert.equal(shown.includes(PLUS_COPY.subtitle), false);
    assert.deepEqual(glyphs(view.root).slice(1, 5), ['check_circle', 'check_circle', 'check_circle', 'check_circle']);
    assert.ok(shown.includes('Your plan'));
    assert.equal(findByProp(view.root, 'role', 'radiogroup').length, 0);
    assert.equal(shown.some((text) => text.startsWith('Subscribe')), false);
    press(button(view.root, 'Manage subscription'));
    assert.equal(paywall.openManage.calls.length, 1);
    assert.equal(paywall.links.manage, 'https://play.google.com/store/account/subscriptions?sku=remove_ads_monthly&package=io.github.kunal26das.yify');
  });

  it('a billing issue replaces the status line', () => {
    const {shown} = show(storeState({active: true, extra: {billingIssue: true}}));
    assert.ok(shown.includes(PLUS_COPY.statusBilling));
  });
});

describe('PlusOfferView on the web', () => {
  it('the hero title is the page heading only where the top app bar is hidden', () => {
    const web = createKit({web: true});
    const webView = web.load('src/features/monetization/components/PlusOffer.tsx', {
      '../plus/usePaywall': {usePaywall: () => assert.fail('the view test renders PlusOfferView')},
      '../platform/links': {linkProps: (url) => ({href: url})},
      '../platform/heroHeading': web.load('src/features/monetization/platform/heroHeading.web.ts'),
    }).PlusOfferView;
    const paywall = {...paywallModel({state: webState('play_link'), mode: 'play_link', placement: 'plus_route', chosen: null, now: NOW, locale: 'en-US'}), ...actions()};
    const headings = (width, container) => {
      web.rn.setWindowDimensions({width, height: 800});
      const view = render(React.createElement(webView, {paywall, container}));
      return findByProp(view.root, 'role', 'heading').map((node) => texts(node).join(''));
    };
    assert.deepEqual(headings(1280, 'page'), [PLUS_NAME]);
    assert.deepEqual(headings(412, 'page'), []);
    assert.deepEqual(headings(1280, 'sheet'), []);
  });

  it('play_link signed out: three benefits, the Play CTA and sign-in, no restore or disclosure', () => {
    const {view, paywall, shown} = show(webState('play_link'));
    assert.deepEqual(findByProp(view.root, 'role', 'listitem').map((node) => texts(node)[0]), ['Unlimited lists', 'Your year in review', 'Accent themes']);
    const cta = button(view.root, PLUS_COPY.webCtaPlay);
    assert.equal(PLUS_COPY.webCtaPlay, `Get ${PLUS_NAME} on Google Play`);
    assert.equal(cta.props.disabled, false);
    press(cta);
    assert.equal(paywall.openPlay.calls.length, 1);
    assert.equal(paywall.links.playListing, PLAY_LISTING_URL);
    press(button(view.root, 'Already a member? Sign in'));
    assert.equal(paywall.signIn.calls.length, 1);
    assert.equal(shown.includes('Restore purchases'), false);
    assert.equal(shown.includes(PLUS_COPY.disclosure), false);
    assert.equal(shown.includes(PLUS_COPY.benefits.no_ads.headline), false);
  });

  it('play_link signed in: the refresh hint and Refresh status', () => {
    const {view, paywall, shown} = show(webState('play_link', 'uid-a'));
    assert.ok(shown.includes(PLUS_COPY.webRefreshHint));
    press(button(view.root, 'Refresh status'));
    assert.equal(paywall.refresh.calls.length, 1);
    assert.equal(shown.includes('Already a member? Sign in'), false);
  });

  it('play_link member: status, Refresh and no Play CTA', () => {
    const {shown} = show(webState('play_link', 'uid-a', true));
    assert.ok(shown.includes('Your plan'));
    assert.ok(shown.includes('Refresh status'));
    assert.equal(shown.includes(PLUS_COPY.webCtaPlay), false);
  });

  it('web_checkout signed out asks to sign in and offers no restore', () => {
    const {view, paywall, shown} = show(webState('web_checkout'));
    press(button(view.root, 'Already a member? Sign in'));
    assert.equal(paywall.signIn.calls.length, 1);
    assert.equal(shown.includes('Restore purchases'), false);
  });
});
