import {APP_NAME, PLUS_NAME} from '@/core/config/app';
import type {PlusEntitlement} from '@/features/monetization/public/types';

export const PLUS_CARD_COPY = {
  title: PLUS_NAME,
  noAds: `No ${APP_NAME} ads`,
  lists: 'Unlimited lists',
  insights: 'Your year in review',
  accents: 'Accent themes',
  seePlus: 'See Plus',
  active: 'Plus is active.',
  billing: "There's a payment problem with your subscription. Update your payment method to keep Plus.",
  manage: 'Manage subscription',
} as const;

export const PLUS_CARD_HREF = '/plus?source=you_card';

export const PLUS_CARD_BENEFITS: readonly string[] = [PLUS_CARD_COPY.noAds, PLUS_CARD_COPY.lists, PLUS_CARD_COPY.insights, PLUS_CARD_COPY.accents];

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

export function manageUrl(entitlement: Pick<PlusEntitlement, 'managementUrl'>): string | null {
  if (!entitlement.managementUrl) return null;
  try {
    const url = new URL(entitlement.managementUrl);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
