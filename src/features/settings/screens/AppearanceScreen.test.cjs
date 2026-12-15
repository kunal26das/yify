const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const {PLUS_NAME} = loadTs('src/core/config/app.ts');
const DEFAULTS = {theme: 'system', accent: 'default', trailerCaptions: false, region: null, services: {}};

function loadAppearance({preferences = DEFAULTS, status = 'free', known = 'free'} = {}) {
  const kit = createKit();
  const {tokens} = kit.load('src/core/ui/theme/tokens.ts');
  const setPreference = spy();
  const openPaywall = spy();
  const ensureKnown = spy(async () => known);
  const {AppearanceScreen} = kit.load('src/features/settings/screens/AppearanceScreen.tsx', {
    '../public/preferences': {usePreferences: (select) => select(preferences), setPreference},
    '@/features/monetization/public/plus': {
      usePlus: () => ({status, entitlement: {billingIssue: false}, ensureKnown, openPaywall}),
      effectiveAccent: ({stored, status: current, fallback}) => (current === 'plus' ? stored : fallback),
    },
  });
  return {tokens, AppearanceScreen, setPreference, openPaywall, ensureKnown};
}

function radios(view, group) {
  const [container] = view.byLabel(group).filter((node) => node.props.role === 'radiogroup');
  return container.findAll((node) => node.type === 'Pressable' && node.props.role === 'radio');
}

test('the theme control sets System, Light or Dark', () => {
  const {AppearanceScreen, setPreference} = loadAppearance();
  const view = render(React.createElement(AppearanceScreen));
  const options = radios(view, 'Theme');
  assert.deepEqual(options.map((node) => [node.props['aria-label'], node.props['aria-checked']]), [['System', true], ['Light', false], ['Dark', false]]);
  act(() => options[1].props.onPress({}));
  assert.deepEqual(setPreference.calls, [['theme', 'light']]);
  view.unmount();
});

test('non-members see locked Plus accents that open the paywall', async () => {
  const {tokens, AppearanceScreen, setPreference, openPaywall} = loadAppearance({preferences: {...DEFAULTS, accent: 'accent2'}});
  const view = render(React.createElement(AppearanceScreen));
  const swatches = radios(view, 'Accent');
  assert.deepEqual(swatches.map((node) => node.props['aria-label']), [
    tokens.accentNames.default,
    `${tokens.accentNames.accent1}, ${PLUS_NAME}`,
    `${tokens.accentNames.accent2}, ${PLUS_NAME}`,
    `${tokens.accentNames.accent3}, ${PLUS_NAME}`,
  ]);
  assert.deepEqual(swatches.map((node) => node.props['aria-checked']), [true, false, false, false]);
  assert.equal(swatches.filter((node) => node.findAll((child) => child.type === 'Glyph' && child.props.name === 'lock').length > 0).length, 3);
  await act(async () => {
    swatches[2].props.onPress({});
  });
  assert.deepEqual(openPaywall.calls, [['accent_theme']]);
  assert.equal(setPreference.calls.length, 0);
  await act(async () => {
    swatches[0].props.onPress({});
  });
  assert.deepEqual(setPreference.calls, [['accent', 'default']]);
  view.unmount();
});

test('members pick any accent and the stored one is selected', async () => {
  const {AppearanceScreen, setPreference, openPaywall} = loadAppearance({status: 'plus', preferences: {...DEFAULTS, accent: 'accent2'}});
  const view = render(React.createElement(AppearanceScreen));
  const swatches = radios(view, 'Accent');
  assert.deepEqual(swatches.map((node) => node.props['aria-checked']), [false, false, true, false]);
  assert.equal(view.root.findAll((node) => node.type === 'Glyph' && node.props.name === 'lock').length, 0);
  await act(async () => {
    swatches[3].props.onPress({});
  });
  assert.deepEqual(setPreference.calls, [['accent', 'accent3']]);
  assert.equal(openPaywall.calls.length, 0);
  view.unmount();
});

test('an unknown Plus status is resolved before deciding', async () => {
  const member = loadAppearance({status: 'unknown', known: 'plus'});
  const view = render(React.createElement(member.AppearanceScreen));
  await act(async () => {
    radios(view, 'Accent')[1].props.onPress({});
  });
  assert.equal(member.ensureKnown.calls.length, 1);
  assert.deepEqual(member.setPreference.calls, [['accent', 'accent1']]);
  view.unmount();
  const free = loadAppearance({status: 'unknown', known: 'free'});
  const other = render(React.createElement(free.AppearanceScreen));
  await act(async () => {
    radios(other, 'Accent')[1].props.onPress({});
  });
  assert.deepEqual(free.openPaywall.calls, [['accent_theme']]);
  other.unmount();
});

test('the captions switch sets trailerCaptions', () => {
  const {AppearanceScreen, setPreference} = loadAppearance();
  const view = render(React.createElement(AppearanceScreen));
  const [toggle] = view.byRole('switch');
  assert.equal(toggle.props['aria-checked'], false);
  assert.ok(texts(toggle).includes('Show captions'));
  assert.ok(texts(toggle).includes('Turn on captions when a trailer starts, if available.'));
  act(() => toggle.props.onPress({}));
  assert.deepEqual(setPreference.calls, [['trailerCaptions', true]]);
  view.unmount();
});
