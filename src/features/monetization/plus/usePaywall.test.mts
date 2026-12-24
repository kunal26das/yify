import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, describe, it} from 'node:test';
import type {AnalyticsEvent} from '@/core/platform/telemetry/events';
import type {PlusMode} from '@/features/monetization/plus/mode';
import type {PlusEvent, PlusOffer, PlusState} from '@/features/monetization/plus/plusMachine';
import type {Paywall} from '@/features/monetization/plus/usePaywall';
import type {EntitlementSnapshot, PaywallPlacement} from '@/features/monetization/public/types';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import {React, act, createKit, render, spy} from '../../../core/ui/testing/kit.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import type {SecurityModule} from '../../../../desktop/security.cts';

type WindowOpenHandler = (details: {url: string}) => {action: 'allow' | 'deny'; overrideBrowserWindowOptions?: unknown};

interface FakeContents {
  on: () => undefined;
  setWindowOpenHandler: (handler: WindowOpenHandler) => void;
  handler?: WindowOpenHandler;
}

interface SetupOptions {
  mode?: PlusMode;
  active?: boolean;
  uid?: string | null;
  web?: boolean;
  mocks?: Mocks;
  signInAvailable?: boolean;
}

const require = createRequire(import.meta.url);
const security: SecurityModule = require('../../../../desktop/security.cts');
const scope = globalThis as {window?: {open: (url: string) => void; location: {href: string}}; yifyDesktop?: unknown};

const FUTURE = '2099-01-15T00:00:00.000Z';
const MANAGE = 'https://billing.example.com/manage';
const MONTHLY: PlusOffer = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL: PlusOffer = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', pricePerMonthLabel: '$0.83', priceMicros: 10_000_000};

function entitlement(active: boolean): EntitlementSnapshot {
  return active
    ? {active: true, productId: 'remove_ads_monthly_web', store: 'rc_billing', expiresAt: FUTURE, willRenew: true, billingIssue: false, managementUrl: MANAGE}
    : {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null};
}

afterEach(() => {
  delete scope.window;
  delete scope.yifyDesktop;
});

function setup({mode = 'web_checkout', active = false, uid = 'uid-a', web = mode === 'web_checkout', mocks = {}, signInAvailable = true}: SetupOptions = {}) {
  const kit = createKit({web});
  const machine = kit.load<typeof import('@/features/monetization/plus/plusMachine')>('src/features/monetization/plus/plusMachine.ts');
  const {createStore} = kit.load<typeof import('@/core/store/createStore')>('src/core/store/createStore.ts');
  const play = (state: PlusState, events: PlusEvent[]) => events.reduce((current, event) => machine.reducePlus(current, event).state, state);
  let state = play(machine.initialPlusState(mode), [{type: 'BOOT', now: Date.now(), cache: null, support: 'supported'}, {type: 'AUTH_CHANGED', uid}]);
  if (uid !== null) {
    state = play(state, [{type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'}]);
    state = play(state, [{type: 'IDENTITY_SYNCED', revision: state.identity.revision, customer: {appUserId: uid, entitlement: entitlement(active)}, now: Date.now()}]);
    if (mode === 'web_checkout') state = play(state, [{type: 'OFFERS_REQUESTED'}, {type: 'OFFERS_LOADED', revision: state.identity.revision, offers: [MONTHLY, ANNUAL]}]);
  }
  const store = createStore({load: () => state, serverState: state});
  const detach = spy();
  const controller = {mode, store, dispatch: spy(), attachPaywall: spy(() => detach)};
  const tracked: AnalyticsEvent[] = [];
  const signIn = spy(async () => true);
  const openUrl = spy(async () => true);
  const {usePaywall} = kit.load<typeof import('@/features/monetization/plus/usePaywall')>('src/features/monetization/plus/usePaywall.ts', {
    './plusRuntime': {plusController: () => controller},
    '@/core/platform/telemetry/events': {track: (event: AnalyticsEvent) => tracked.push(event)},
    '@/features/account/public/session': {signIn, useSession: () => ({ready: true, signingIn: false, available: signInAvailable, account: null, error: null})},
    '@/core/platform/openUrl': {openUrl},
    ...mocks,
  });
  const seen: {current: Paywall | null} = {current: null};
  function Probe({placement}: {placement: PaywallPlacement}) {
    seen.current = usePaywall(placement);
    return null;
  }
  return {controller, detach, tracked, signIn, openUrl, seen, store, mount: (placement: PaywallPlacement) => render(React.createElement(Probe, {placement})), Probe};
}

describe('usePaywall (C1.9, C5.5)', () => {
  it('attaches the paywall once per mount and detaches it on unmount', () => {
    const h = setup();
    const view = h.mount('plus_route');
    assert.equal(h.controller.attachPaywall.calls.length, 1);
    assert.equal(h.detach.calls.length, 0);
    act(() => h.store.set((state) => ({...state, message: 'restore_none'})));
    view.update(React.createElement(h.Probe, {placement: 'list_limit'}));
    assert.equal(h.controller.attachPaywall.calls.length, 1);
    assert.equal(h.detach.calls.length, 0);
    view.unmount();
    assert.equal(h.detach.calls.length, 1);
  });

  it('sends one paywall_view per placement with the mode and the Plus flag', () => {
    const h = setup();
    const view = h.mount('plus_route');
    assert.deepEqual(h.tracked, [{name: 'paywall_view', params: {placement: 'plus_route', mode: 'web_checkout', plus: 0}}]);
    act(() => h.store.set((state) => ({...state, message: 'restore_none'})));
    assert.equal(h.tracked.length, 1);
    view.update(React.createElement(h.Probe, {placement: 'list_limit'}));
    assert.deepEqual(h.tracked.at(-1), {name: 'paywall_view', params: {placement: 'list_limit', mode: 'web_checkout', plus: 0}});
    assert.equal(h.tracked.length, 2);
    view.unmount();

    const member = setup({active: true});
    member.mount('you_card');
    assert.deepEqual(member.tracked, [{name: 'paywall_view', params: {placement: 'you_card', mode: 'web_checkout', plus: 1}}]);

    const app = setup({mode: 'web_link'});
    app.mount('insights');
    assert.deepEqual(app.tracked, [{name: 'paywall_view', params: {placement: 'insights', mode: 'web_link', plus: 0}}]);
  });

  it('the website dispatches the purchase, restore, refresh and offer retry for the current placement and plan', () => {
    const h = setup();
    h.mount('list_limit');
    assert.equal(h.seen.current!.selectedOfferId, MONTHLY.id);
    assert.equal(h.seen.current!.canPurchase, true);
    assert.equal(h.seen.current!.canRestore, true);
    assert.equal(h.seen.current!.links.checkout, null);
    h.seen.current!.purchase();
    act(() => h.seen.current!.select(ANNUAL.id));
    assert.equal(h.seen.current!.selectedOfferId, ANNUAL.id);
    h.seen.current!.purchase();
    h.seen.current!.restore();
    h.seen.current!.refresh();
    h.seen.current!.retryOffers();
    h.seen.current!.openCheckout();
    assert.deepEqual(h.controller.dispatch.calls.map(([event]) => event), [
      {type: 'PURCHASE_REQUESTED', offerId: MONTHLY.id, placement: 'list_limit'},
      {type: 'PURCHASE_REQUESTED', offerId: ANNUAL.id, placement: 'list_limit'},
      {type: 'RESTORE_REQUESTED'},
      {type: 'WEB_IDENTIFY_REQUESTED', reason: 'paywall'},
      {type: 'REFRESH_REQUESTED'},
      {type: 'OFFERS_REQUESTED'},
    ]);
    assert.deepEqual(h.openUrl.calls, []);
  });

  it('the apps never purchase: they record the open and send the placement to the website /plus', () => {
    const h = setup({mode: 'web_link'});
    h.mount('accent_theme');
    assert.equal(h.seen.current!.canPurchase, false);
    assert.equal(h.seen.current!.canRestore, false);
    assert.equal(h.seen.current!.disclosure, null);
    assert.equal(h.seen.current!.links.checkout, 'https://yify.expo.app/plus?source=accent_theme');
    h.seen.current!.purchase();
    h.seen.current!.openCheckout();
    assert.deepEqual(h.controller.dispatch.calls.map(([event]) => event), [{type: 'CHECKOUT_OPENED', placement: 'accent_theme'}]);
    assert.deepEqual(h.openUrl.calls, [['https://yify.expo.app/plus?source=accent_theme']]);
    h.seen.current!.signIn();
    assert.equal(h.signIn.calls.length, 1);
  });

  it('the model follows whether this build can sign in', () => {
    assert.equal(setup({mode: 'web_link', uid: null}).seen.current, null);
    const offered = setup({mode: 'web_link', uid: null});
    offered.mount('you_card');
    assert.equal(offered.seen.current!.signInAvailable, true);
    const hidden = setup({mode: 'web_link', uid: null, signInAvailable: false});
    hidden.mount('you_card');
    assert.equal(hidden.seen.current!.signInAvailable, false);
  });

  it('Android opens the website /plus in an in-app browser tab', () => {
    const browser = {openBrowserAsync: spy(() => Promise.resolve({type: 'opened'}))};
    const kit = createKit();
    const openUrl = kit.load<typeof import('@/core/platform/openUrl')>('src/core/platform/openUrl.ts', {'expo-web-browser': browser});
    const h = setup({mode: 'web_link', uid: null, mocks: {'@/core/platform/openUrl': openUrl}});
    h.mount('list_limit');
    h.seen.current!.openCheckout();
    assert.equal(browser.openBrowserAsync.calls.length, 1);
    assert.equal(browser.openBrowserAsync.calls[0][0], 'https://yify.expo.app/plus?source=list_limit');
  });

  it('a tester build opens the preview website it reads the catalog from', () => {
    const h = setup({mode: 'web_link', mocks: {'@/core/api/baseUrl': {API_ORIGIN: 'https://yify--v2.expo.app'}}});
    h.mount('plus_route');
    assert.equal(h.seen.current!.links.checkout, 'https://yify--v2.expo.app/plus?source=plus_route');
  });

  it('the desktop app opens the website /plus in the system browser', () => {
    scope.yifyDesktop = {isDesktop: true, apiOrigin: 'https://yify.expo.app'};
    const opened: string[] = [];
    scope.window = {open: (url) => opened.push(url), location: {href: ''}};
    const baseUrl = loadTs<typeof import('@/core/api/baseUrl.web')>('src/core/api/baseUrl.web.ts');
    const openUrl = loadTs<typeof import('@/core/platform/openUrl.web')>('src/core/platform/openUrl.web.ts');
    const h = setup({mode: 'web_link', web: true, mocks: {'@/core/api/baseUrl': baseUrl, '@/core/platform/openUrl': openUrl}});
    h.mount('you_card');
    h.seen.current!.openCheckout();
    assert.deepEqual(opened, ['https://yify.expo.app/plus?source=you_card']);
    const external: string[] = [];
    const contents: FakeContents = {on: () => undefined, setWindowOpenHandler: (handler) => {
      contents.handler = handler;
    }};
    security.hardenWebContents(contents, {appOrigin: () => 'http://127.0.0.1:41783', openExternal: (url) => external.push(url), childWindowOptions: () => ({})});
    assert.deepEqual(contents.handler!({url: opened[0]}), {action: 'deny'});
    assert.deepEqual(external, ['https://yify.expo.app/plus?source=you_card']);
  });

  it('no checkout link opens without a safe https origin', () => {
    const h = setup({mode: 'web_link', mocks: {'@/core/api/baseUrl': {API_ORIGIN: 'http://10.0.2.2:8081'}}});
    h.mount('plus_route');
    assert.equal(h.seen.current!.links.checkout, null);
    h.seen.current!.openCheckout();
    assert.deepEqual(h.controller.dispatch.calls, []);
    assert.deepEqual(h.openUrl.calls, []);
  });

  it('opens Manage externally for a member and does nothing for a free user', () => {
    for (const mode of ['web_checkout', 'web_link'] as const) {
      const member = setup({mode, active: true});
      member.mount('you_card');
      assert.equal(member.seen.current!.links.manage, MANAGE);
      member.seen.current!.openManage();
      assert.deepEqual(member.openUrl.calls, [[MANAGE, {external: true}]]);

      const free = setup({mode});
      free.mount('you_card');
      assert.equal(free.seen.current!.links.manage, null);
      free.seen.current!.openManage();
      assert.deepEqual(free.openUrl.calls, []);
    }
  });
});
