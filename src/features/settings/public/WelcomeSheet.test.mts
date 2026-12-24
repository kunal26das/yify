import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {GUIDE_URL, PRIVACY_URL, TERMS_URL} = loadTs<typeof import('@/core/config/legal')>('src/core/config/legal.ts');

function loadWelcome({confirmed = false, analytics = false}: {confirmed?: boolean; analytics?: boolean} = {}) {
  const kit = createKit();
  const state = {confirmed};
  const confirmWelcome = spy();
  const openUrl = spy(async () => true);
  const {WelcomeSheet, WELCOME_COPY, WELCOME_TEST_ID} = kit.load<typeof import('@/features/settings/public/WelcomeSheet')>('src/features/settings/public/WelcomeSheet.tsx', {
    './welcome': {useWelcomeConfirmed: () => state.confirmed, confirmWelcome},
    './consent': {getConsent: () => ({analytics, youtube: false, noticeVersion: '', decidedAt: null})},
    './ConsentPrompt': {CONSENT_COPY: {body: `Google Analytics measures how ${APP_NAME} is used.`}},
    '@/core/platform/openUrl': {openUrl},
  });
  return {kit, state, confirmWelcome, openUrl, WelcomeSheet, WELCOME_COPY, WELCOME_TEST_ID};
}

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return hosts(root, 'Pressable').find((node) => texts(node).includes(label));
}

test('a first visit shows one modal welcome with the 18+ copy, the analytics choice and the legal links', () => {
  const {WelcomeSheet, WELCOME_TEST_ID} = loadWelcome();
  const view = render(React.createElement(WelcomeSheet));
  const [modal] = hosts(view.root, 'Modal');
  assert.equal(modal.props.visible, true);
  assert.equal(view.root.findAll((node) => node.props.testID === WELCOME_TEST_ID && typeof node.type === 'string').length, 1);
  const lines = texts(view.root).filter((line) => line !== '');
  for (const line of [
    `Welcome to ${APP_NAME}`,
    `${APP_NAME} is for adults aged 18 and over.`,
    'I am 18 or older',
    'Usage analytics',
    `Google Analytics measures how ${APP_NAME} is used.`,
    'Privacy policy',
    'Terms and conditions',
    `About ${APP_NAME}`,
    'Continue',
  ]) assert.ok(lines.includes(line), line);
  assert.equal(lines.includes('Close'), false);
  assert.equal(view.byLabel('Close').length, 0);
  const switches = view.byRole('switch');
  assert.equal(switches.length, 2);
  assert.deepEqual(switches.map((node) => node.props['aria-checked']), [false, false]);
  view.unmount();
});

test('Continue stays disabled until the visitor confirms they are 18 or older, then records the analytics choice', () => {
  const {WelcomeSheet, confirmWelcome} = loadWelcome();
  const view = render(React.createElement(WelcomeSheet));
  assert.equal(pressable(view.root, 'Continue')!.props.disabled, true);
  press(view.byRole('switch')[0]);
  assert.equal(view.byRole('switch')[0].props['aria-checked'], true);
  assert.equal(pressable(view.root, 'Continue')!.props.disabled, false);
  press(view.byRole('switch')[1]);
  press(pressable(view.root, 'Continue')!);
  assert.deepEqual(confirmWelcome.calls, [[true]]);
  view.unmount();
});

test('analytics starts from an earlier answer and can be declined', () => {
  const {WelcomeSheet, confirmWelcome} = loadWelcome({analytics: true});
  const view = render(React.createElement(WelcomeSheet));
  assert.equal(view.byRole('switch')[1].props['aria-checked'], true);
  press(view.byRole('switch')[1]);
  press(view.byRole('switch')[0]);
  press(pressable(view.root, 'Continue')!);
  assert.deepEqual(confirmWelcome.calls, [[false]]);
  view.unmount();
});

test('the welcome cannot be dismissed without confirming, and its links open the policy, the terms and the guide', () => {
  const {WelcomeSheet, openUrl, kit} = loadWelcome();
  const view = render(React.createElement(WelcomeSheet));
  assert.equal(kit.rn.BackHandler.exitApp.calls.length, 0);
  act(() => hosts(view.root, 'Modal')[0].props.onRequestClose());
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, true);
  for (const label of ['Privacy policy', 'Terms and conditions', `About ${APP_NAME}`]) press(pressable(view.root, label)!);
  assert.deepEqual(openUrl.calls.map(([url]) => url), [PRIVACY_URL, TERMS_URL, GUIDE_URL]);
  view.unmount();
});

test('Android back while the welcome is open leaves the app, as v1\'s 18+ gate did, and never confirms or closes the welcome', () => {
  const {WelcomeSheet, confirmWelcome, kit} = loadWelcome();
  const view = render(React.createElement(WelcomeSheet));
  act(() => hosts(view.root, 'Modal')[0].props.onRequestClose());
  assert.equal(kit.rn.BackHandler.exitApp.calls.length, 1);
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, true);
  assert.deepEqual(confirmWelcome.calls, []);
  view.unmount();
});

test('a confirmed visitor never sees the welcome again', () => {
  const {WelcomeSheet, state} = loadWelcome({confirmed: true});
  const view = render(React.createElement(WelcomeSheet));
  assert.equal(hosts(view.root, 'Modal').length, 0);
  act(() => {
    state.confirmed = false;
  });
  view.update(React.createElement(WelcomeSheet));
  assert.equal(hosts(view.root, 'Modal').length, 1);
  view.unmount();
});
