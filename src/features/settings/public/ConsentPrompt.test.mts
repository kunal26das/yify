import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Consent} from '@/core/domain/preferences';
import {React, act, createKit, flatStyle, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {Kit} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

interface PromptOptions {
  consent?: Consent;
  welcomed?: boolean;
  deferred?: boolean;
  playerOpen?: boolean;
  plusSheetOpen?: boolean;
  width?: number;
  plusModule?: (kit: Kit) => unknown;
}

type SharedPlus = ReturnType<typeof realPlusModule>;

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {PRIVACY_URL} = loadTs<typeof import('@/core/config/legal')>('src/core/config/legal.ts');
const {DEFAULT_CONSENT} = loadTs<typeof import('@/core/domain/preferences')>('src/core/domain/preferences.ts');
const DECIDED: Consent = {analytics: true, youtube: true, noticeVersion: 'v3', decidedAt: '2026-12-01T10:00:00.000Z'};

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function fakePlusController(kit: Kit) {
  const {createStore} = kit.load<typeof import('@/core/store/createStore')>('src/core/store/createStore.ts');
  const {initialPlusState} = kit.load<typeof import('@/features/monetization/plus/plusMachine')>('src/features/monetization/plus/plusMachine.ts');
  return {
    store: createStore({load: () => initialPlusState('web_link'), serverState: initialPlusState('web_link')}),
    boot: spy(),
    dispatch: spy(),
    start: spy(),
    status: () => 'free',
    ensureKnown: spy(() => Promise.resolve('free')),
  };
}

function realPlusModule(kit: Kit) {
  const sheet = kit.load<typeof import('@/features/monetization/plus/paywallSheet')>('src/features/monetization/plus/paywallSheet.ts');
  const controller = fakePlusController(kit);
  const plus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {
    '../plus/plusRuntime': {plusController: () => controller},
    '../plus/paywallSheet': sheet,
  });
  return {plus, sheet};
}

function loadPrompt({consent = DEFAULT_CONSENT, welcomed = true, deferred = false, playerOpen = false, plusSheetOpen = false, width = 390, plusModule}: PromptOptions = {}) {
  const kit = createKit();
  kit.rn.setWindowDimensions({width});
  const route = {pathname: '/'};
  const state = {consent, welcomed, deferred, playerOpen, plusSheetOpen};
  const stopWatching = spy();
  const answerConsentPrompt = spy();
  const observeConsentPath = spy();
  const watchConsentPromptTime = spy(() => stopWatching);
  const setOverlayHeight = spy();
  const openUrl = spy(async () => true);
  const {ConsentPrompt} = kit.load<typeof import('@/features/settings/public/ConsentPrompt')>('src/features/settings/public/ConsentPrompt.tsx', {
    'expo-router': {...kit.mocks['expo-router'], usePathname: () => route.pathname},
    './consent': {useConsent: () => state.consent, useConsentPromptDeferred: () => state.deferred, answerConsentPrompt, observeConsentPath, watchConsentPromptTime},
    './welcome': {useWelcomeConfirmed: () => state.welcomed},
    '@/core/ui/overlays': {usePlayerOpen: () => state.playerOpen},
    '@/features/monetization/public/plus': plusModule ? plusModule(kit) : {usePlusSheetOpen: () => state.plusSheetOpen},
    '@/core/ui/overlayInset': {setOverlayHeight},
    '@/core/platform/openUrl': {openUrl},
  });
  return {kit, ConsentPrompt, route, state, stopWatching, answerConsentPrompt, observeConsentPath, watchConsentPromptTime, setOverlayHeight, openUrl};
}

test('a due prompt is a labelled region with the B4.13 copy and three answers', () => {
  const {ConsentPrompt, answerConsentPrompt, openUrl} = loadPrompt();
  const view = render(React.createElement(ConsentPrompt));
  const [region] = view.byRole('region');
  assert.equal(region.props['aria-label'], 'Privacy choice');
  const lines = texts(region);
  assert.ok(lines.includes('Allow usage analytics?'));
  assert.ok(lines.includes(`Google Analytics measures how ${APP_NAME} is used with a random app ID, never your name or email. You can change this anytime in You › Privacy.`));
  act(() => pressable(region, 'Privacy policy')!.props.onPress({}));
  assert.deepEqual(openUrl.calls, [[PRIVACY_URL]]);
  act(() => pressable(region, 'Allow')!.props.onPress({}));
  act(() => pressable(region, 'Not now')!.props.onPress({}));
  act(() => view.byLabel('Close').find((node) => node.type === 'Pressable')!.props.onPress({}));
  assert.deepEqual(answerConsentPrompt.calls, [[true], [false], [false]]);
  view.unmount();
});

test('the prompt stays away once decided, once deferred, while a trailer plays and while the Plus sheet is open', () => {
  for (const options of [{consent: DECIDED}, {deferred: true}, {playerOpen: true}, {plusSheetOpen: true}]) {
    const {ConsentPrompt} = loadPrompt(options);
    const view = render(React.createElement(ConsentPrompt));
    assert.equal(view.byRole('region').length, 0);
    view.unmount();
  }
  const migrated = loadPrompt({consent: {...DECIDED, noticeVersion: '2'}});
  const view = render(React.createElement(migrated.ConsentPrompt));
  assert.equal(view.byRole('region').length, 1);
  view.unmount();
});

test('the first-run welcome asks instead, so the card waits until the welcome is confirmed', () => {
  const first = loadPrompt({welcomed: false});
  const view = render(React.createElement(first.ConsentPrompt));
  assert.equal(view.byRole('region').length, 0);
  assert.equal(first.observeConsentPath.calls.length, 0);
  assert.equal(first.watchConsentPromptTime.calls.length, 0);
  act(() => {
    first.state.welcomed = true;
  });
  view.update(React.createElement(first.ConsentPrompt));
  assert.equal(view.byRole('region').length, 1);
  view.unmount();
});

test('route changes and visible time feed the deferral rules', () => {
  const {ConsentPrompt, route, state, observeConsentPath, watchConsentPromptTime, stopWatching} = loadPrompt();
  const view = render(React.createElement(ConsentPrompt));
  assert.deepEqual(observeConsentPath.calls, [['/', true]]);
  assert.equal(watchConsentPromptTime.calls.length, 1);
  route.pathname = '/title/movie/603-the-matrix';
  view.update(React.createElement(ConsentPrompt));
  assert.deepEqual(observeConsentPath.calls.at(-1), ['/title/movie/603-the-matrix', true]);
  state.playerOpen = true;
  view.update(React.createElement(ConsentPrompt));
  assert.deepEqual(observeConsentPath.calls.at(-1), ['/title/movie/603-the-matrix', false]);
  assert.equal(stopWatching.calls.length, 1);
  state.playerOpen = false;
  state.consent = DECIDED;
  route.pathname = '/browse';
  view.update(React.createElement(ConsentPrompt));
  assert.equal(observeConsentPath.calls.some(([path]) => path === '/browse'), false);
  assert.equal(watchConsentPromptTime.calls.length, 1);
  view.unmount();
});

test('the prompt never shows over the Plus sheet, stops counting visible time and returns once the sheet closes', () => {
  const {ConsentPrompt, state, observeConsentPath, watchConsentPromptTime, stopWatching, setOverlayHeight} = loadPrompt();
  const view = render(React.createElement(ConsentPrompt));
  assert.equal(view.byRole('region').length, 1);
  assert.equal(watchConsentPromptTime.calls.length, 1);
  state.plusSheetOpen = true;
  view.update(React.createElement(ConsentPrompt));
  assert.equal(view.byRole('region').length, 0);
  assert.deepEqual(observeConsentPath.calls.at(-1), ['/', false]);
  assert.equal(stopWatching.calls.length, 1);
  assert.deepEqual(setOverlayHeight.calls.at(-1), ['consent', null]);
  state.plusSheetOpen = false;
  view.update(React.createElement(ConsentPrompt));
  assert.equal(view.byRole('region').length, 1);
  assert.deepEqual(observeConsentPath.calls.at(-1), ['/', true]);
  assert.equal(watchConsentPromptTime.calls.length, 2);
  view.unmount();
});

test('opening the paywall through the Plus public API hides the prompt until the sheet closes', () => {
  let shared = null as SharedPlus | null;
  const {ConsentPrompt} = loadPrompt({
    plusModule: (kit) => {
      shared = realPlusModule(kit);
      return shared.plus;
    },
  });
  const view = render(React.createElement(ConsentPrompt));
  assert.equal(view.byRole('region').length, 1);
  act(() => shared!.plus.openPaywall('you_card'));
  assert.equal(shared!.plus.isPlusSheetOpen(), true);
  assert.equal(view.byRole('region').length, 0);
  act(() => shared!.sheet.closePaywallSheet());
  assert.equal(shared!.plus.isPlusSheetOpen(), false);
  assert.equal(view.byRole('region').length, 1);
  view.unmount();
});

test('the card sits above the navigation bar on compact screens and reserves its height', () => {
  const {kit, ConsentPrompt, state, setOverlayHeight} = loadPrompt();
  const {tokens} = kit.load<typeof import('@/core/ui/theme/tokens')>('src/core/ui/theme/tokens.ts');
  const view = render(React.createElement(ConsentPrompt));
  const [region] = view.byRole('region');
  const anchor = flatStyle(region.parent!.props.style);
  const bottom = tokens.layout.navigationBarHeight + 16 + 8;
  assert.equal(anchor.bottom, bottom);
  assert.equal(anchor.left, tokens.space.sm);
  assert.equal(anchor.right, tokens.space.sm);
  act(() => region.props.onLayout({nativeEvent: {layout: {height: 180}}}));
  assert.deepEqual(setOverlayHeight.calls.at(-1), ['consent', 180 + bottom]);
  state.consent = DECIDED;
  view.update(React.createElement(ConsentPrompt));
  assert.deepEqual(setOverlayHeight.calls.at(-1), ['consent', null]);
  view.unmount();
});

test('on medium and expanded windows the card is 400 dp at the bottom left', () => {
  const {kit, ConsentPrompt} = loadPrompt({width: 1280});
  const {tokens} = kit.load<typeof import('@/core/ui/theme/tokens')>('src/core/ui/theme/tokens.ts');
  const view = render(React.createElement(ConsentPrompt));
  const [region] = view.byRole('region');
  assert.equal(flatStyle(region.props.style).width, 400);
  const anchor = flatStyle(region.parent!.props.style);
  assert.equal(anchor.left, tokens.layout.navigationRailWidth + tokens.space.xl);
  assert.equal(anchor.right, undefined);
  view.unmount();
});
