import {APP_NAME, PACKAGE_ID, PLUS_NAME} from '@/core/config/app';
import type {PlusEntitlement} from '@/features/monetization/public/types';
import type {PlusSurface} from './platform/plusSurface';

export const PLUS_CARD_COPY = {
  title: PLUS_NAME,
  noAds: `No ${APP_NAME} ads`,
  lists: 'Unlimited lists',
  insights: 'Your year in review',
  accents: 'Accent themes',
  seePlus: 'See Plus',
  active: 'Plus is active.',
  billing: "There's a payment problem with your subscription. Update your payment method in Google Play to keep Plus.",
  manage: 'Manage subscription',
  signIn: 'Already a member? Sign in',
  refresh: 'Refresh status',
} as const;

export const PLUS_CARD_HREF = '/plus?source=you_card';

const PLAY_HOST = 'play.google.com';

export function plusBenefits(surface: PlusSurface): string[] {
  const shared = [PLUS_CARD_COPY.lists, PLUS_CARD_COPY.insights, PLUS_CARD_COPY.accents];
  return surface === 'android' ? [PLUS_CARD_COPY.noAds, ...shared] : shared;
}

export function formatPlusDate(iso: string | null, locale?: string): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString(locale, {year: 'numeric', month: 'long', day: 'numeric'});
}

export function plusStatusLine(entitlement: Pick<PlusEntitlement, 'expiresAt' | 'willRenew'>, locale?: string): string {
  const date = formatPlusDate(entitlement.expiresAt, locale);
  if (date === null) return PLUS_CARD_COPY.active;
  return entitlement.willRenew ? `Plus is active. Renews on ${date}.` : `Plus is active until ${date}.`;
}

function safeHttpsUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function playSubscriptionsUrl(productId: string | null): string {
  const sku = productId?.split(':')[0] ?? '';
  const query = sku ? `sku=${encodeURIComponent(sku)}&package=${PACKAGE_ID}` : `package=${PACKAGE_ID}`;
  return `https://${PLAY_HOST}/store/account/subscriptions?${query}`;
}

export function manageUrl(entitlement: Pick<PlusEntitlement, 'managementUrl' | 'store' | 'productId'>, surface: PlusSurface): string | null {
  const given = safeHttpsUrl(entitlement.managementUrl);
  if (surface === 'android') {
    if (entitlement.store !== 'play_store') return null;
    return given !== null && given.hostname === PLAY_HOST ? given.toString() : playSubscriptionsUrl(entitlement.productId);
  }
  if (given !== null) return given.toString();
  return entitlement.store === 'play_store' ? playSubscriptionsUrl(entitlement.productId) : null;
}
