process.env.TZ = 'UTC';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, flatStyle, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const {APP_NAME} = loadTs('src/core/config/app.ts');
const {formatPlusDate} = loadTs('src/features/you/plusCopy.ts');
const SIGNED_OUT = {ready: true, signingIn: false, available: true, account: null, error: null};
const ACCOUNT = {uid: 'u1', name: 'Ada', email: 'ada@example.com', photoUrl: null};
const FREE_ENTITLEMENT = {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null, status: 'free', source: 'none', appUserId: null, checkedAt: null};
const MEMBER = {...FREE_ENTITLEMENT, active: true, status: 'plus', productId: 'yify_plus:monthly', store: 'play_store', expiresAt: '2027-01-15T10:00:00.000Z', willRenew: true, source: 'store'};
const PLAY_FALLBACK = 'https://play.google.com/store/account/subscriptions?sku=yify_plus&package=io.github.kunal26das.yify';

function pressable(root, label) {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadPlusCard({web = false, checkout = false, status = 'free', entitlement = FREE_ENTITLEMENT, session = SIGNED_OUT} = {}) {
  const kit = createKit({web});
  const ensureKnown = spy(async () => status === 'plus' ? 'plus' : 'free');
  const openPaywall = spy();
  const track = spy();
  const openUrl = spy(async () => true);
  const signInWithFeedback = spy(async () => false);
  const surface = web
    ? {...loadTs('src/features/you/platform/plusSurface.web.ts'), WEB_CHECKOUT: checkout}
    : kit.load('src/features/you/platform/plusSurface.ts', {'@/core/platform/openUrl': {openUrl}});
  const extra = {
    '@/features/monetization/public/plus': {usePlus: () => ({status, entitlement, ensureKnown, openPaywall})},
    '@/features/account/public/session': {useSession: () => session},
    '@/features/account/public/signInFeedback': {signInWithFeedback},
    '@/core/platform/telemetry/events': {track},
    '../platform/plusSurface': surface,
  };
  if (web) extra['@/core/ui/components/GetItOnGooglePlay'] = kit.load('src/core/ui/components/GetItOnGooglePlay.web.tsx');
  const {PlusCard} = kit.load('src/features/you/components/PlusCard.tsx', extra);
  return {kit, PlusCard, ensureKnown, track, openUrl, signInWithFeedback};
}

test('Android non-members see the four benefits and See Plus', () => {
  const {kit, PlusCard} = loadPlusCard();
  const view = render(React.createElement(PlusCard));
  const lines = texts(view.root);
  assert.ok(lines.includes(`${APP_NAME} Plus`));
  assert.ok(lines.includes('Plus'));
  for (const benefit of [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes']) assert.ok(lines.includes(benefit), benefit);
  act(() => pressable(view.root, 'See Plus').props.onPress({}));
  assert.deepEqual(kit.router.push.calls, [['/plus?source=you_card']]);
  view.unmount();
});

test('the web play_link card makes no claim about ads and links to Google Play', async () => {
  const {PlusCard, track, signInWithFeedback} = loadPlusCard({web: true});
  const view = render(React.createElement(PlusCard));
  const lines = texts(view.root);
  assert.equal(lines.some((line) => /ads/i.test(line)), false);
  assert.deepEqual(lines.filter((line) => ['Unlimited lists', 'Your year in review', 'Accent themes'].includes(line)), ['Unlimited lists', 'Your year in review', 'Accent themes']);
  assert.ok(lines.includes(`Get ${APP_NAME} Plus on Google Play`));
  assert.equal(pressable(view.root, 'See Plus'), undefined);
  const badge = view.byLabel('Get it on Google Play')[0];
  assert.equal(badge.props.href, 'https://play.google.com/store/apps/details?id=io.github.kunal26das.yify');
  act(() => badge.props.onPress({}));
  assert.deepEqual(track.calls, [[{name: 'play_store_open', params: {placement: 'you_card'}}]]);
  await act(async () => {
    pressable(view.root, 'Already a member? Sign in').props.onPress({});
  });
  assert.equal(signInWithFeedback.calls.length, 1);
  view.unmount();
});

test('signed-in web visitors can refresh their Plus status', async () => {
  const {PlusCard, ensureKnown} = loadPlusCard({web: true, status: 'unknown', session: {...SIGNED_OUT, account: ACCOUNT}});
  const view = render(React.createElement(PlusCard));
  assert.equal(pressable(view.root, 'Already a member? Sign in'), undefined);
  await act(async () => {
    pressable(view.root, 'Refresh status').props.onPress({});
  });
  assert.equal(ensureKnown.calls.length, 1);
  view.unmount();
});

test('web checkout builds show See Plus instead of the Play link', () => {
  const {PlusCard} = loadPlusCard({web: true, checkout: true});
  const view = render(React.createElement(PlusCard));
  assert.ok(pressable(view.root, 'See Plus'));
  assert.equal(view.byLabel('Get it on Google Play').length, 0);
  view.unmount();
});

test('members see the renewal date and manage the subscription in Google Play', () => {
  const {PlusCard, openUrl} = loadPlusCard({status: 'plus', entitlement: MEMBER});
  const view = render(React.createElement(PlusCard));
  assert.ok(texts(view.root).includes(`Plus is active. Renews on ${formatPlusDate(MEMBER.expiresAt)}.`));
  act(() => pressable(view.root, 'Manage subscription').props.onPress({}));
  assert.deepEqual(openUrl.calls, [[PLAY_FALLBACK, {external: true}]]);
  view.unmount();
  const lapsing = loadPlusCard({status: 'plus', entitlement: {...MEMBER, willRenew: false}});
  const ending = render(React.createElement(lapsing.PlusCard));
  assert.ok(texts(ending.root).includes(`Plus is active until ${formatPlusDate(MEMBER.expiresAt)}.`));
  ending.unmount();
});

test('Android shows no manage link for a purchase made outside Google Play', () => {
  const {PlusCard} = loadPlusCard({status: 'plus', entitlement: {...MEMBER, store: 'rc_billing', managementUrl: 'https://billing.example.com/manage'}});
  const view = render(React.createElement(PlusCard));
  assert.equal(pressable(view.root, 'Manage subscription'), undefined);
  view.unmount();
});

test('a billing issue turns the card into an error with the payment message', () => {
  const {kit, PlusCard} = loadPlusCard({status: 'plus', entitlement: {...MEMBER, billingIssue: true}});
  const view = render(React.createElement(PlusCard));
  const [alert] = view.byRole('alert');
  assert.ok(alert);
  assert.ok(texts(alert).includes("There's a payment problem with your subscription. Update your payment method in Google Play to keep Plus."));
  const theme = kit.load('src/core/ui/theme/tokens.ts').tokens.colors.dark;
  assert.equal(flatStyle(alert.props.style).backgroundColor, theme.errorContainer);
  assert.ok(pressable(alert, 'Manage subscription'));
  view.unmount();
});
