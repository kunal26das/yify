import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PlusEntitlement, PlusStatus} from '@/features/monetization/public/types';
import {React, act, createKit, flatStyle, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

process.env.TZ = 'UTC';
const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {formatPlusDate} = loadTs<typeof import('@/features/you/plusCopy')>('src/features/you/plusCopy.ts');
const FREE_ENTITLEMENT: PlusEntitlement = {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null, status: 'free', source: 'none', appUserId: null, checkedAt: null};
const MANAGE = 'https://billing.example.com/manage';
const MEMBER: PlusEntitlement = {...FREE_ENTITLEMENT, active: true, status: 'plus', productId: 'remove_ads_monthly_web', store: 'rc_billing', expiresAt: '2027-01-15T10:00:00.000Z', willRenew: true, source: 'store', managementUrl: MANAGE};
const BENEFITS = [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes'];

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadPlusCard({web = false, status = 'free', entitlement = FREE_ENTITLEMENT}: {web?: boolean; status?: PlusStatus; entitlement?: PlusEntitlement} = {}) {
  const kit = createKit({web});
  const ensureKnown = spy(async () => status === 'plus' ? 'plus' : 'free');
  const openPaywall = spy();
  const openUrl = spy(async () => true);
  const surface = web
    ? loadTs<typeof import('@/features/you/platform/plusSurface.web')>('src/features/you/platform/plusSurface.web.ts')
    : kit.load<typeof import('@/features/you/platform/plusSurface')>('src/features/you/platform/plusSurface.ts', {'@/core/platform/openUrl': {openUrl}});
  const {PlusCard} = kit.load<typeof import('@/features/you/components/PlusCard')>('src/features/you/components/PlusCard.tsx', {
    '@/features/monetization/public/plus': {usePlus: () => ({status, entitlement, ensureKnown, openPaywall})},
    '../platform/plusSurface': surface,
  });
  return {kit, PlusCard, openUrl};
}

test('Android non-members see the four benefits and See Plus', () => {
  const {kit, PlusCard} = loadPlusCard();
  const view = render(React.createElement(PlusCard));
  const lines = texts(view.root);
  assert.ok(lines.includes(`${APP_NAME} Plus`));
  assert.ok(lines.includes('Plus'));
  for (const benefit of BENEFITS) assert.ok(lines.includes(benefit), benefit);
  act(() => pressable(view.root, 'See Plus')!.props.onPress({}));
  assert.deepEqual(kit.router.push.calls, [['/plus?source=you_card']]);
  view.unmount();
});

test('the web card lists the same benefits and opens the Plus page, with no store link', () => {
  const {kit, PlusCard} = loadPlusCard({web: true});
  const view = render(React.createElement(PlusCard));
  const lines = texts(view.root);
  assert.deepEqual(lines.filter((line) => BENEFITS.includes(line)), BENEFITS);
  assert.equal(lines.some((line) => /google|\bplay\b/i.test(line)), false);
  const seePlus = pressable(view.root, 'See Plus')!;
  assert.equal(seePlus.props.href, '/plus?source=you_card');
  act(() => seePlus.props.onPress({preventDefault() {}}));
  assert.deepEqual(kit.router.push.calls, [['/plus?source=you_card']]);
  view.unmount();
});

test('members see the renewal date and manage the subscription at the account management URL', () => {
  const {PlusCard, openUrl} = loadPlusCard({status: 'plus', entitlement: MEMBER});
  const view = render(React.createElement(PlusCard));
  assert.ok(texts(view.root).includes(`Plus is active. Renews on ${formatPlusDate(MEMBER.expiresAt)}.`));
  act(() => pressable(view.root, 'Manage subscription')!.props.onPress({}));
  assert.deepEqual(openUrl.calls, [[MANAGE, {external: true}]]);
  view.unmount();
  const lapsing = loadPlusCard({status: 'plus', entitlement: {...MEMBER, willRenew: false}});
  const ending = render(React.createElement(lapsing.PlusCard));
  assert.ok(texts(ending.root).includes(`Plus is active until ${formatPlusDate(MEMBER.expiresAt)}.`));
  ending.unmount();
});

test('the web member card links to the management URL and no manage link appears without a safe URL', () => {
  const web = loadPlusCard({web: true, status: 'plus', entitlement: MEMBER});
  const view = render(React.createElement(web.PlusCard));
  assert.equal(pressable(view.root, 'Manage subscription')!.props.href, MANAGE);
  view.unmount();
  for (const managementUrl of [null, 'http://billing.example.com/manage']) {
    const {PlusCard} = loadPlusCard({status: 'plus', entitlement: {...MEMBER, managementUrl}});
    const bare = render(React.createElement(PlusCard));
    assert.equal(pressable(bare.root, 'Manage subscription'), undefined);
    bare.unmount();
  }
});

test('a billing issue turns the card into an error with the payment message', () => {
  const {kit, PlusCard} = loadPlusCard({status: 'plus', entitlement: {...MEMBER, billingIssue: true}});
  const view = render(React.createElement(PlusCard));
  const [alert] = view.byRole('alert');
  assert.ok(alert);
  assert.ok(texts(alert).includes("There's a payment problem with your subscription. Update your payment method to keep Plus."));
  const theme = kit.load<typeof import('@/core/ui/theme/tokens')>('src/core/ui/theme/tokens.ts').tokens.colors.dark;
  assert.equal(flatStyle(alert.props.style).backgroundColor, theme.errorContainer);
  assert.ok(pressable(alert, 'Manage subscription'));
  view.unmount();
});
