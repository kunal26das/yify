import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Consent} from '@/core/domain/preferences';
import {React, act, createKit, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {PRIVACY_URL, SUPPORT_EMAIL} = loadTs<typeof import('@/core/config/legal')>('src/core/config/legal.ts');

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadPrivacy({consent = {analytics: false, youtube: true, noticeVersion: '3', decidedAt: '2026-12-01T10:00:00.000Z'}, ads = true, required = true}: {consent?: Consent; ads?: boolean; required?: boolean} = {}) {
  const kit = createKit();
  const setConsent = spy();
  const show = spy(async () => undefined);
  const openUrl = spy(async () => true);
  const {PrivacySettingsScreen} = kit.load<typeof import('@/features/settings/screens/PrivacySettingsScreen')>('src/features/settings/screens/PrivacySettingsScreen.tsx', {
    '../public/consent': {useConsent: () => consent, setConsent},
    '@/features/monetization/public/ads': {useAdPrivacyOptions: () => ({required, show})},
    '../platform/capabilities': {SHOWS_IN_APP_ADS: ads},
    '@/core/platform/openUrl': {...loadTs<typeof import('@/core/platform/externalUrl')>('src/core/platform/externalUrl.ts'), openUrl},
  });
  return {PrivacySettingsScreen, setConsent, show, openUrl};
}

test('the analytics and YouTube switches write consent', () => {
  const {PrivacySettingsScreen, setConsent} = loadPrivacy();
  const view = render(React.createElement(PrivacySettingsScreen));
  const [analytics, youtube] = view.byRole('switch');
  assert.equal(analytics.props['aria-checked'], false);
  assert.ok(texts(analytics).includes(`Google Analytics measures how ${APP_NAME} is used with a random app ID, never your name or email.`));
  assert.equal(youtube.props['aria-checked'], true);
  assert.ok(texts(youtube).includes('Trailers play from YouTube, which receives your IP address and what you watch, and may set cookies.'));
  act(() => analytics.props.onPress({}));
  act(() => youtube.props.onPress({}));
  assert.deepEqual(setConsent.calls, [[{analytics: true}], [{youtube: false}]]);
  view.unmount();
});

test('ad privacy choices appear only on Android when UMP requires them', async () => {
  const {PrivacySettingsScreen, show} = loadPrivacy();
  const view = render(React.createElement(PrivacySettingsScreen));
  assert.ok(texts(view.root).includes(`Review how Google uses data for ads in ${APP_NAME}.`));
  await act(async () => {
    pressable(view.root, 'Ad privacy choices')!.props.onPress({});
  });
  assert.equal(show.calls.length, 1);
  view.unmount();
  for (const options of [{required: false}, {ads: false}]) {
    const other = loadPrivacy(options);
    const hidden = render(React.createElement(other.PrivacySettingsScreen));
    assert.equal(texts(hidden.root).includes('Ad privacy choices'), false);
    hidden.unmount();
  }
});

test('the data request emails support and the policy opens the privacy page', () => {
  const {PrivacySettingsScreen, openUrl} = loadPrivacy();
  const view = render(React.createElement(PrivacySettingsScreen));
  act(() => pressable(view.root, 'Request a copy of your data')!.props.onPress({}));
  act(() => pressable(view.root, 'Privacy policy')!.props.onPress({}));
  assert.deepEqual(openUrl.calls, [[`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${APP_NAME} data request`)}`], [PRIVACY_URL]]);
  view.unmount();
});
