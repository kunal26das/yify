const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, hosts, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const {APP_NAME} = loadTs('src/core/config/app.ts');
const SIGNED_OUT = {ready: true, signingIn: false, available: true, account: null, error: null};
const ACCOUNT = {uid: 'u1', name: 'Ada', email: 'ada@example.com', photoUrl: null};
const REGIONS = [{code: 'IN', name: 'India'}, {code: 'US', name: 'United States'}];

function pressable(root, label) {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

const DEFAULT_BROWSE = {genre: null, quality: null, minimumRating: 0, sort: 'date_added', order: 'desc'};

function loadList({session = SIGNED_OUT, status = 'free', ads = true, services = [8, 119], versionCode = 116, browseDefaults = DEFAULT_BROWSE, alerts = 'Daily · 7 PM', web = false} = {}) {
  const kit = createKit({web});
  const openPaywall = spy();
  const {SettingsList} = kit.load('src/features/settings/public/SettingsList.tsx', {
    '@/features/account/public/session': {useSession: () => session},
    '@/features/alerts/public/summary': {useAlertsSummary: () => alerts},
    '@/features/monetization/public/plus': {usePlus: () => ({status, entitlement: {billingIssue: false}, ensureKnown: async () => status, openPaywall})},
    '../platform/capabilities': {SHOWS_IN_APP_ADS: ads},
    './region': {useEffectiveRegion: () => 'IN'},
    './preferences': {usePreferences: (select) => select({browseDefaults})},
    './streaming': {useRegions: () => ({regions: REGIONS, status: 'success', retry: () => undefined}), useMyServices: () => services},
    'expo-constants': {__esModule: true, default: {expoConfig: {android: {versionCode}}}},
  });
  return {kit, SettingsList, openPaywall};
}

test('the signed-out Android list has the B4.11 groups and rows', () => {
  const {kit, SettingsList, openPaywall} = loadList();
  const view = render(React.createElement(SettingsList));
  const lines = texts(view.root);
  for (const line of ['Settings', 'Appearance', 'Browse defaults', 'Default', 'Notifications', 'Daily · 7 PM', 'Region and services', 'India · 2 services', 'Privacy', 'Ads', 'Ad-free with Plus', 'About', `About ${APP_NAME}`, 'Version 2.0.0 (116)']) {
    assert.ok(lines.includes(line), line);
  }
  assert.equal(lines.includes('Account'), false);
  for (const [label, href] of [['Appearance', '/settings/appearance'], ['Browse defaults', '/settings/browse'], ['Notifications', '/settings/notifications'], ['Region and services', '/settings/streaming'], ['Privacy', '/settings/privacy'], [`About ${APP_NAME}`, '/settings/about']]) {
    act(() => pressable(view.root, label).props.onPress({}));
    assert.deepEqual(kit.router.push.calls.at(-1), [href]);
  }
  act(() => pressable(view.root, 'Ad-free with Plus').props.onPress({}));
  assert.deepEqual(openPaywall.calls, [['ad_free_row']]);
  assert.equal(pressable(view.root, 'Version 2.0.0 (116)'), undefined);
  view.unmount();
});

test('signed-in users get the Account row', () => {
  const {kit, SettingsList} = loadList({session: {...SIGNED_OUT, account: ACCOUNT}, services: [8]});
  const view = render(React.createElement(SettingsList));
  assert.ok(texts(view.root).includes('India · 1 service'));
  act(() => pressable(view.root, 'Account').props.onPress({}));
  assert.deepEqual(kit.router.push.calls, [['/settings/account']]);
  view.unmount();
});

test('the Ads group is only for Android non-members', () => {
  for (const options of [{status: 'plus'}, {ads: false}]) {
    const {SettingsList} = loadList(options);
    const view = render(React.createElement(SettingsList));
    assert.equal(texts(view.root).includes('Ad-free with Plus'), false);
    assert.equal(texts(view.root).includes('Ads'), false);
    view.unmount();
  }
});

test('the version row drops the build when there is none', () => {
  const {SettingsList} = loadList({versionCode: null});
  const view = render(React.createElement(SettingsList));
  assert.ok(texts(view.root).includes('Version 2.0.0'));
  view.unmount();
});

test('the Browse defaults row summarises the saved defaults the way v1 did', () => {
  for (const [browseDefaults, summary] of [
    [{...DEFAULT_BROWSE, sort: 'seeds'}, 'Seeds'],
    [{...DEFAULT_BROWSE, genre: 'sci-fi'}, 'Sci-Fi'],
    [{...DEFAULT_BROWSE, quality: '2160p', minimumRating: 7}, '2 changed'],
  ]) {
    const {SettingsList} = loadList({browseDefaults});
    const view = render(React.createElement(SettingsList));
    assert.ok(texts(view.root).includes(summary), summary);
    view.unmount();
  }
});

test('the Notifications row leads with the Material Symbols Rounded bell', () => {
  for (const web of [false, true]) {
    const {SettingsList} = loadList({web});
    const view = render(React.createElement(SettingsList));
    const glyphs = hosts(pressable(view.root, 'Notifications'), 'Glyph').map((node) => node.props.name);
    assert.equal(glyphs[0], 'notifications', web ? 'web' : 'android');
    assert.equal(glyphs.includes('movie'), false);
    view.unmount();
  }
});

test('the Notifications row shows whether alerts are off, blocked or how they arrive', () => {
  for (const summary of ['Off', 'Blocked', 'On · 2160p']) {
    const {SettingsList} = loadList({alerts: summary});
    const view = render(React.createElement(SettingsList));
    const lines = texts(view.root);
    assert.equal(lines[lines.indexOf('Notifications') + 1], summary);
    view.unmount();
  }
});
