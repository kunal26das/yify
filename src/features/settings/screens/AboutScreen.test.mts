import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, hosts, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {GUIDE_URL, LICENSES_URL, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL} = loadTs<typeof import('@/core/config/legal')>('src/core/config/legal.ts');

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadAbout({diagnostics = false, web = false}: {diagnostics?: boolean; web?: boolean} = {}) {
  const kit = createKit({web});
  const openUrl = spy(async () => true);
  const triggerDiagnostic = spy();
  const platform = {'@/core/platform/openUrl': {...loadTs<typeof import('@/core/platform/externalUrl')>('src/core/platform/externalUrl.ts'), openUrl}};
  const {AboutScreen} = kit.load<typeof import('@/features/settings/screens/AboutScreen')>('src/features/settings/screens/AboutScreen.tsx', {
    ...platform,
    ...(web ? {'../platform/links': loadTs<typeof import('@/features/settings/platform/links.web')>('src/features/settings/platform/links.web.ts', platform)} : {}),
    '@/core/platform/telemetry/diagnostics': {DIAGNOSTICS_ENABLED: diagnostics, triggerDiagnostic},
    'expo-constants': {__esModule: true, default: {expoConfig: {android: {versionCode: 116}}}},
  });
  return {AboutScreen, openUrl, triggerDiagnostic};
}

function mail(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

test('About carries the B4.14 attributions with the TMDB logo and notice', () => {
  const {AboutScreen} = loadAbout();
  const view = render(React.createElement(AboutScreen));
  const lines = texts(view.root);
  for (const line of [
    APP_NAME,
    'Version 2.0.2 (116)',
    'Data sources',
    'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    'Streaming availability data by JustWatch.',
    "Trailers play in the YouTube player. YouTube's Terms of Service and Google's Privacy Policy apply.",
    `${APP_NAME} does not host, stream or sell movies or TV shows. To watch a title, use one of the services listed under Where to watch.`,
  ]) {
    assert.ok(lines.includes(line), line);
  }
  const [logo] = view.byRole('img').filter((node) => node.props['aria-label'] === 'TMDB');
  assert.deepEqual(hosts(logo, 'ExpoImage').map((node) => node.props.source), ['assets/attribution/tmdb.svg']);
  assert.equal(lines.some((line) => /being rebuilt/.test(line)), false);
  view.unmount();
});

test('every About link opens its destination', () => {
  const {AboutScreen, openUrl} = loadAbout();
  const view = render(React.createElement(AboutScreen));
  const logoLink = view.byLabel('TMDB').find((node) => node.type === 'Pressable');
  act(() => logoLink!.props.onPress({}));
  for (const label of ['JustWatch', 'YouTube Terms of Service', 'Google Privacy Policy', `How ${APP_NAME} works`, 'Privacy policy', 'Terms of use', 'Open-source licenses', 'Report a problem', 'Copyright concerns']) {
    act(() => pressable(view.root, label)!.props.onPress({}));
  }
  assert.deepEqual(openUrl.calls.map(([url]) => url), [
    'https://www.themoviedb.org',
    'https://www.justwatch.com',
    'https://www.youtube.com/t/terms',
    'https://policies.google.com/privacy',
    GUIDE_URL,
    PRIVACY_URL,
    TERMS_URL,
    LICENSES_URL,
    mail(`${APP_NAME} problem report`),
    mail(`${APP_NAME} copyright concern`),
  ]);
  view.unmount();
});

test('on the web the guide, policy and terms rows are links to their static pages', () => {
  const {AboutScreen} = loadAbout({web: true});
  const view = render(React.createElement(AboutScreen));
  const href = (label: string) => pressable(view.root, label)!.props.href;
  assert.equal(href(`How ${APP_NAME} works`), GUIDE_URL);
  assert.equal(href('Privacy policy'), PRIVACY_URL);
  assert.equal(href('Terms of use'), TERMS_URL);
  assert.equal(href('Open-source licenses'), 'https://yify.expo.app/licenses.html');
  assert.equal(pressable(view.root, `How ${APP_NAME} works`)!.props.hrefAttrs.target, '_blank');
  view.unmount();
});

test('seven taps on the version reveal the diagnostics only in diagnostic builds', () => {
  const {AboutScreen, triggerDiagnostic} = loadAbout({diagnostics: true});
  const view = render(React.createElement(AboutScreen));
  const version = pressable(view.root, 'Version 2.0.2 (116)');
  for (let tap = 0; tap < 6; tap += 1) act(() => pressable(view.root, 'Version 2.0.2 (116)')!.props.onPress({}));
  assert.equal(pressable(view.root, 'JS crash'), undefined);
  act(() => version!.props.onPress({}));
  for (const label of ['JS crash', 'Native crash', 'NDK crash']) act(() => pressable(view.root, label)!.props.onPress({}));
  assert.deepEqual(triggerDiagnostic.calls, [['js_fatal'], ['native_java'], ['native_ndk']]);
  view.unmount();
  const release = loadAbout();
  const plain = render(React.createElement(release.AboutScreen));
  assert.equal(pressable(plain.root, 'Version 2.0.2 (116)'), undefined);
  plain.unmount();
});
