import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {PlusOfferContainer} from '@/features/monetization/components/PlusOffer';
import type {PlusMode} from '@/features/monetization/plus/mode';
import type {PlusEvent, PlusOffer, PlusState} from '@/features/monetization/plus/plusMachine';
import type {EntitlementSnapshot, PaywallPlacement} from '@/features/monetization/public/types';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {React, createKit, findByProp, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';

interface AccountOptions {
  uid?: string | null;
  active?: boolean;
  extra?: Partial<EntitlementSnapshot>;
  support?: 'supported' | 'no_key';
}

interface CheckoutOptions {
  uid?: string | null;
  active?: boolean;
  extra?: Partial<EntitlementSnapshot>;
  offers?: PlusOffer[];
}

interface ShowOptions {
  placement?: PaywallPlacement;
  container?: PlusOfferContainer;
  chosen?: string | null;
  origin?: string;
  signInAvailable?: boolean;
}

const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const MANAGE = 'https://billing.example.com/manage';
const MONTHLY: PlusOffer = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL: PlusOffer = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000};

const kit = createKit();
const machine = kit.load<typeof import('@/features/monetization/plus/plusMachine')>('src/features/monetization/plus/plusMachine.ts');
const {APP_NAME, PLUS_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {PLUS_COPY} = kit.load<typeof import('@/features/monetization/plus/copy')>('src/features/monetization/plus/copy.ts');
const {paywallModel} = kit.load<typeof import('@/features/monetization/plus/usePaywall')>('src/features/monetization/plus/usePaywall.ts', {
  './plusRuntime': {plusController: () => assert.fail('the view test never reaches the runtime')},
  '@/features/account/public/session': {signIn: async () => false},
  '@/core/platform/openUrl': {openUrl: async () => true},
  '@/core/platform/telemetry/events': {track: () => undefined},
});
const opened: string[] = [];
const {PlusOfferView} = kit.load<typeof import('@/features/monetization/components/PlusOffer')>('src/features/monetization/components/PlusOffer.tsx', {
  '../plus/usePaywall': {usePaywall: () => assert.fail('the view test renders PlusOfferView')},
  '../platform/links': {linkProps: (url: string) => ({onPress: () => opened.push(url)})},
});
const BENEFITS = [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes'];

function entitlement(active: boolean, extra: Partial<EntitlementSnapshot> = {}): EntitlementSnapshot {
  return active
    ? {active: true, productId: 'remove_ads_monthly_web', store: 'rc_billing', expiresAt: '2027-01-15T00:00:00.000Z', willRenew: true, billingIssue: false, managementUrl: MANAGE, ...extra}
    : {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null};
}

function play(state: PlusState, events: PlusEvent[]): PlusState {
  return events.reduce((current, event) => machine.reducePlus(current, event).state, state);
}

function accountState(mode: PlusMode, {uid = 'uid-a', active = false, extra = {}, support = 'supported'}: AccountOptions = {}): PlusState {
  const signedIn = play(machine.initialPlusState(mode), [{type: 'BOOT', now: NOW, cache: null, support}, {type: 'AUTH_CHANGED', uid}]);
  if (uid === null || support === 'no_key') return signedIn;
  const identifying = play(signedIn, [{type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]);
  return play(identifying, [{type: 'IDENTITY_SYNCED', revision: identifying.identity.revision, customer: {appUserId: uid, entitlement: entitlement(active, extra)}, now: NOW}]);
}

function checkoutState({uid = 'uid-a', active = false, extra = {}, offers = [MONTHLY, ANNUAL]}: CheckoutOptions = {}): PlusState {
  const identified = accountState('web_checkout', {uid, active, extra});
  if (uid === null) return identified;
  return play(identified, [{type: 'OFFERS_REQUESTED'}, {type: 'OFFERS_LOADED', revision: identified.identity.revision, offers}]);
}

function actions() {
  return {
    select: spy(), purchase: spy(), restore: spy(), refresh: spy(), retryOffers: spy(), openManage: spy(), openCheckout: spy(), signIn: spy(),
  };
}

function show(state: PlusState, {placement = 'plus_route', container = 'sheet', chosen = null, origin, signInAvailable}: ShowOptions = {}) {
  const paywall = {...paywallModel({state, mode: state.mode, placement, chosen, now: NOW, locale: 'en-US', origin, signInAvailable}), ...actions()};
  const view = render(React.createElement(PlusOfferView, {paywall, container}));
  return {view, paywall, shown: texts(view.root)};
}

function button(root: TestInstance, label: string): TestInstance {
  const found = hosts(root, 'Pressable').filter((node) => texts(node).includes(label));
  assert.equal(found.length, 1, label);
  return found[0];
}

function glyphs(root: TestInstance): string[] {
  return hosts(root, 'Glyph').map((node) => node.props.name);
}

function benefitsOf(root: TestInstance): string[] {
  return findByProp(root, 'role', 'listitem').map((node) => texts(node)[0]);
}

describe('PlusOfferView on the website (B4.12)', () => {
  it('a signed-in free visitor sees the benefits, monthly preselected, the CTA, the disclosure and restore', () => {
    const {view, paywall, shown} = show(checkoutState());
    assert.equal(findByProp(view.root, 'role', 'heading').length, 0);
    assert.ok(shown.includes(PLUS_COPY.subtitle));
    assert.deepEqual(benefitsOf(view.root), BENEFITS);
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
    assert.equal(shown.includes(PLUS_COPY.checkoutLink), false);
    press(button(view.root, 'Restore purchases'));
    assert.equal(paywall.restore.calls.length, 1);
    press(button(view.root, 'Terms'));
    press(button(view.root, 'Privacy policy'));
    assert.equal(opened.length, 2);
    assert.ok(opened.every((url) => url.startsWith('https://yify.expo.app/')));
  });

  it('the page shows the title under the top app bar heading and the placement leads the benefits', () => {
    const {view, shown} = show(checkoutState(), {container: 'page', placement: 'list_limit'});
    assert.equal(findByProp(view.root, 'role', 'heading').length, 0);
    assert.ok(shown.includes(PLUS_NAME));
    assert.equal(benefitsOf(view.root)[0], 'Unlimited lists');
  });

  it('a chosen yearly plan moves the check and the CTA price', () => {
    const {view} = show(checkoutState(), {chosen: ANNUAL.id});
    assert.deepEqual(findByProp(view.root, 'role', 'radio').map((node) => node.props['aria-checked']), [false, true]);
    button(view.root, 'Subscribe for $10.00 / year');
  });

  it('a signed-out visitor is asked to sign in to subscribe, with no plans, restore or disclosure', () => {
    const {view, paywall, shown} = show(checkoutState({uid: null}));
    assert.deepEqual(benefitsOf(view.root), BENEFITS);
    assert.ok(shown.includes(PLUS_COPY.checkoutSignInHint));
    press(button(view.root, 'Continue with Google'));
    assert.equal(paywall.signIn.calls.length, 1);
    assert.equal(findByProp(view.root, 'role', 'radiogroup').length, 0);
    assert.equal(shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(shown.includes('Restore purchases'), false);
    assert.equal(shown.includes(PLUS_COPY.disclosure), false);
  });

  it('a pending payment disables the CTA and the plans, says so and still allows restore', () => {
    const base = checkoutState();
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
    const purchasing = play(checkoutState(), [{type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'}]);
    const {view} = show(purchasing);
    const cta = button(view.root, 'Subscribe for $1.00 / month');
    assert.equal(cta.props['aria-busy'], true);
    assert.equal(cta.props.disabled, true);
  });

  it('failures are announced as alerts', () => {
    const base = checkoutState();
    for (const [code, message] of [['network', PLUS_COPY.messages.purchase_failed], ['not_allowed', PLUS_COPY.messages.purchase_failed], ['already_owned', PLUS_COPY.messages.already_owned]] as const) {
      const failed = play(base, [
        {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'plus_route'},
        {type: 'PURCHASE_FAILED', revision: base.identity.revision, error: {code, sdkCode: null}},
      ]);
      const {view, shown} = show(failed);
      const alerts = findByProp(view.root, 'role', 'alert');
      if (code === 'already_owned') {
        assert.equal(alerts.length, 0);
        assert.ok(shown.includes(message));
      } else {
        assert.equal(alerts.length, 1, code);
        assert.deepEqual(texts(alerts[0]), [message]);
      }
    }
  });

  it('plans that fail to load offer Try again; loading plans show placeholders', () => {
    const identified = accountState('web_checkout');
    const configured = play(identified, [{type: 'OFFERS_REQUESTED'}]);
    const loading = show(configured);
    assert.equal(findByProp(loading.view.root, 'role', 'radiogroup').length, 0);
    assert.equal(loading.shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(loading.shown.includes(PLUS_COPY.disclosure), false);
    const failed = play(configured, [{type: 'OFFERS_FAILED', revision: identified.identity.revision, error: {code: 'store', sdkCode: '2'}}]);
    const {view, paywall, shown} = show(failed);
    assert.ok(shown.includes(PLUS_COPY.plansUnavailable));
    press(button(view.root, 'Try again'));
    assert.equal(paywall.retryOffers.calls.length, 1);
  });

  it('a site without checkout, such as a preview without the sandbox key, says plans are unavailable and shows no CTA', () => {
    const empty = show(checkoutState({offers: []}));
    assert.ok(empty.shown.includes(PLUS_COPY.plansUnavailable));
    assert.equal(empty.shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(empty.shown.includes(PLUS_COPY.disclosure), false);
    const keyless = show(accountState('web_checkout', {support: 'no_key'}));
    assert.ok(keyless.shown.includes(PLUS_COPY.plansUnavailable));
    assert.equal(keyless.shown.includes(PLUS_COPY.disclosure), false);
    assert.equal(button(keyless.view.root, 'Restore purchases').props.disabled, true);
  });

  it('a member sees the status line, checked benefits, their plan and Manage', () => {
    const {view, paywall, shown} = show(checkoutState({active: true}));
    assert.ok(shown.includes('Plus is active. Renews on Jan 15, 2027.'));
    assert.equal(shown.includes(PLUS_COPY.subtitle), false);
    assert.deepEqual(glyphs(view.root).slice(1, 5), ['check_circle', 'check_circle', 'check_circle', 'check_circle']);
    assert.ok(shown.includes('Your plan'));
    assert.equal(findByProp(view.root, 'role', 'radiogroup').length, 0);
    assert.equal(shown.some((text) => text.startsWith('Subscribe')), false);
    assert.equal(shown.includes(PLUS_COPY.refresh), false);
    press(button(view.root, 'Manage subscription'));
    assert.equal(paywall.openManage.calls.length, 1);
    assert.equal(paywall.links.manage, MANAGE);
  });

  it('a billing issue replaces the status line', () => {
    const {shown} = show(checkoutState({active: true, extra: {billingIssue: true}}));
    assert.ok(shown.includes(PLUS_COPY.statusBilling));
  });

  it('the hero title is the page heading only where the top app bar is hidden', () => {
    const web = createKit({web: true});
    const webView = web.load<typeof import('@/features/monetization/components/PlusOffer')>('src/features/monetization/components/PlusOffer.tsx', {
      '../plus/usePaywall': {usePaywall: () => assert.fail('the view test renders PlusOfferView')},
      '../platform/links': {linkProps: (url: string) => ({href: url})},
      '../platform/heroHeading': web.load<typeof import('@/features/monetization/platform/heroHeading.web')>('src/features/monetization/platform/heroHeading.web.ts'),
    }).PlusOfferView;
    const paywall = {...paywallModel({state: checkoutState({uid: null}), mode: 'web_checkout', placement: 'plus_route', chosen: null, now: NOW, locale: 'en-US'}), ...actions()};
    const headings = (width: number, container: PlusOfferContainer) => {
      web.rn.setWindowDimensions({width, height: 800});
      const view = render(React.createElement(webView, {paywall, container}));
      return findByProp(view.root, 'role', 'heading').map((node) => texts(node).join(''));
    };
    assert.deepEqual(headings(1280, 'page'), [PLUS_NAME]);
    assert.deepEqual(headings(412, 'page'), []);
    assert.deepEqual(headings(1280, 'sheet'), []);
  });
});

describe('PlusOfferView in the Android and desktop apps', () => {
  it('signed in: the benefits and one button to the website checkout, with the hint and Refresh status; no plans, prices, disclosure or restore', () => {
    const {view, paywall, shown} = show(accountState('web_link'), {placement: 'list_limit'});
    assert.deepEqual(benefitsOf(view.root), ['Unlimited lists', `No ${APP_NAME} ads`, 'Your year in review', 'Accent themes']);
    assert.equal(paywall.links.checkout, 'https://yify.expo.app/plus?source=list_limit');
    const cta = button(view.root, PLUS_COPY.checkoutLink);
    assert.ok(glyphs(cta).includes('open_in_new'));
    press(cta);
    assert.equal(paywall.openCheckout.calls.length, 1);
    assert.ok(shown.includes(PLUS_COPY.checkoutHint));
    press(button(view.root, PLUS_COPY.refresh));
    assert.equal(paywall.refresh.calls.length, 1);
    assert.equal(findByProp(view.root, 'role', 'radiogroup').length, 0);
    assert.equal(shown.some((text) => text.startsWith('Subscribe for') || text.includes('$')), false);
    assert.equal(shown.includes(PLUS_COPY.disclosure), false);
    assert.equal(shown.includes('Restore purchases'), false);
    assert.equal(shown.includes(PLUS_COPY.webSignIn), false);
  });

  it('signed out: the website button, the account hint and sign-in', () => {
    const {view, paywall, shown} = show(accountState('web_link', {uid: null}));
    press(button(view.root, PLUS_COPY.checkoutLink));
    assert.equal(paywall.openCheckout.calls.length, 1);
    assert.ok(shown.includes(PLUS_COPY.checkoutSignedOut));
    press(button(view.root, PLUS_COPY.webSignIn));
    assert.equal(paywall.signIn.calls.length, 1);
    assert.equal(shown.includes(PLUS_COPY.refresh), false);
  });

  it('signed out where sign-in is unavailable, such as a desktop build without a Google client: the website button only', () => {
    const {view, paywall, shown} = show(accountState('web_link', {uid: null}), {signInAvailable: false});
    assert.equal(paywall.signInAvailable, false);
    press(button(view.root, PLUS_COPY.checkoutLink));
    assert.equal(paywall.openCheckout.calls.length, 1);
    assert.equal(shown.includes(PLUS_COPY.checkoutSignedOut), false);
    assert.equal(shown.includes(PLUS_COPY.webSignIn), false);
    assert.equal(shown.includes(PLUS_COPY.refresh), false);
    const signedIn = show(accountState('web_link'), {signInAvailable: false});
    assert.ok(signedIn.shown.includes(PLUS_COPY.checkoutHint), 'a restored account keeps its hint and Refresh status');
    assert.ok(signedIn.shown.includes(PLUS_COPY.refresh));
  });

  it('without a safe website origin the apps say plans are unavailable and offer no button', () => {
    const {view, shown} = show(accountState('web_link'), {origin: 'http://10.0.2.2:8081'});
    assert.ok(shown.includes(PLUS_COPY.plansUnavailable));
    assert.equal(hosts(view.root, 'Pressable').some((node) => texts(node).includes(PLUS_COPY.checkoutLink)), false);
  });

  it('a member sees the status line, Manage and Refresh status, and no website button', () => {
    const {view, paywall, shown} = show(accountState('web_link', {active: true}));
    assert.ok(shown.includes('Plus is active. Renews on Jan 15, 2027.'));
    assert.ok(shown.includes('Your plan'));
    assert.equal(shown.includes(PLUS_COPY.checkoutLink), false);
    press(button(view.root, 'Manage subscription'));
    assert.equal(paywall.openManage.calls.length, 1);
    press(button(view.root, PLUS_COPY.refresh));
    assert.equal(paywall.refresh.calls.length, 1);
  });

  it('no Plus surface names Google Play or links to it', () => {
    const states: PlusState[] = [
      checkoutState(), checkoutState({uid: null}), checkoutState({active: true}), checkoutState({offers: []}),
      accountState('web_link'), accountState('web_link', {uid: null}), accountState('web_link', {active: true}),
    ];
    for (const state of states) {
      const {view, paywall, shown} = show(state);
      assert.deepEqual(shown.filter((text) => /google play|play store/i.test(text)), [], state.mode);
      const links: unknown[] = [...Object.values(paywall.links), ...view.root.findAll((node) => typeof node.props?.href === 'string').map((node) => node.props.href)];
      assert.equal(links.some((url) => typeof url === 'string' && url.includes('play.google')), false, state.mode);
    }
  });
});
