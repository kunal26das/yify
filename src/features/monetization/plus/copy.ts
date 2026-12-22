import {APP_NAME, PACKAGE_ID, PLAY_STORE_URL, PLUS_NAME} from '@/core/config/app';
import {LIMITS} from '@/core/domain/library';
import type {PlusEntitlement} from '../public/types';
import {FREE_CUSTOM_LIST_LIMIT} from '../public/types';
import type {PlusFeature} from './benefits';
import type {PlusMode} from './mode';
import type {PlusMessage, PlusOffer} from './plusMachine';
import {entitlementStatusAt} from './plusMachine';

export const PLAY_LISTING_URL = `${PLAY_STORE_URL}&referrer=utm_source%3Dyify_web%26utm_medium%3Dplus`;

const PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions';
const PLAY_HOST = 'play.google.com';

export const PLUS_COPY = {
  title: PLUS_NAME,
  subtitle: 'Support an independent app and unlock a few extras.',
  benefits: {
    no_ads: {
      headline: `No ${APP_NAME} ads`,
      supporting: `${APP_NAME} shows an occasional full-screen ad on Android. Plus turns it off. YouTube and streaming services may still show their own ads.`,
    },
    unlimited_lists: {
      headline: 'Unlimited lists',
      supporting: `Without Plus you can keep ${FREE_CUSTOM_LIST_LIMIT} custom lists. Plus lifts the limit (fair use: up to ${LIMITS.listsMax} lists).`,
    },
    insights: {
      headline: 'Your year in review',
      supporting: 'Diary insights: titles watched, hours, top genres and your ratings, by month and year.',
    },
    accent_themes: {
      headline: 'Accent themes',
      supporting: 'Choose an accent color for the app.',
    },
  } satisfies Record<PlusFeature, {headline: string; supporting: string}>,
  plansLabel: 'Plans',
  plansUnavailable: "Plans aren't available right now. Try again later.",
  tryAgain: 'Try again',
  disclosure: 'Renews automatically until you cancel. Cancel anytime in Google Play › Payments & subscriptions. Plus stays active until the end of the paid period.',
  restore: 'Restore purchases',
  restoreSignedIn: "Restoring moves Plus to the account you're signed in with.",
  restoreSignedOut: 'Restoring moves Plus to this device.',
  androidSignedOutNote: 'No account needed. Sign in later to use Plus on the web too.',
  webCtaPlay: `Get ${PLUS_NAME} on Google Play`,
  webSignIn: 'Already a member? Sign in',
  webRefreshHint: `Bought Plus on Android? Sign in with the same Google account you use in ${APP_NAME}, then refresh.`,
  refresh: 'Refresh status',
  manage: 'Manage subscription',
  yourPlan: 'Your plan',
  terms: 'Terms',
  privacy: 'Privacy policy',
  rowAdFree: 'Ad-free with Plus',
  insightsLocked: 'Unlock your year in review with Plus',
  seePlus: 'See Plus',
  statusBilling: "There's a payment problem with your subscription. Update your payment method in Google Play to keep Plus.",
  statusActive: 'Plus is active.',
  messages: {
    pending: "Payment pending. Plus unlocks when Google Play confirms it. You don't need to pay again.",
    already_owned: 'Google Play says you already own Plus. Tap Restore purchases.',
    not_granted: "Your payment went through but Plus isn't active yet. Refresh in a minute. You don't need to pay again.",
    offer_unavailable: "This plan isn't available right now. Reload and try again.",
    restore_none: 'No Plus purchase found for this Google Play account.',
    restore_failed: "We couldn't restore purchases. Check your connection and try again.",
    purchase_failed: "The payment didn't go through. If you were charged, refresh before trying again.",
    billing_unavailable: "Google Play billing isn't available on this device.",
    thanks: 'Thank you. Plus is active.',
  } satisfies Record<Exclude<PlusMessage, null>, string>,
} as const;

const ALERTS: ReadonlySet<PlusMessage> = new Set<PlusMessage>(['offer_unavailable', 'restore_failed', 'purchase_failed', 'billing_unavailable']);

export function billingPeriodLabel(period?: string | null): string | null {
  const match = /^P(\d+)([DWMY])$/.exec(period ?? '');
  if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) return null;
  const count = Number(match[1]);
  const unit = {D: 'day', W: 'week', M: 'month', Y: 'year'}[match[2] as 'D' | 'W' | 'M' | 'Y'];
  return `${count === 1 ? '' : `${count} `}${unit}${count === 1 ? '' : 's'}`;
}

export function safeManagementURL(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export function isPlayUrl(value: string): boolean {
  try {
    return new URL(value).hostname === PLAY_HOST;
  } catch {
    return false;
  }
}

export function playSubscriptionsUrl(productId: string | null): string {
  const sku = productId === null ? '' : productId.split(':')[0];
  const query = sku === '' ? `package=${PACKAGE_ID}` : `sku=${encodeURIComponent(sku)}&package=${PACKAGE_ID}`;
  return `${PLAY_SUBSCRIPTIONS_URL}?${query}`;
}

export function manageUrl(entitlement: PlusEntitlement, mode: PlusMode): string | null {
  const safe = safeManagementURL(entitlement.managementUrl);
  const fallback = entitlement.store === 'play_store' ? playSubscriptionsUrl(entitlement.productId) : null;
  if (mode === 'store') {
    if (entitlement.store !== 'play_store') return null;
    return safe !== null && isPlayUrl(safe) ? safe : fallback;
  }
  return safe ?? fallback;
}

export function formatDate(iso: string | null, locale?: string): string | null {
  if (iso === null) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  try {
    return new Intl.DateTimeFormat(locale, {year: 'numeric', month: 'short', day: 'numeric'}).format(time);
  } catch {
    return new Date(time).toISOString().slice(0, 10);
  }
}

export function statusLine(entitlement: PlusEntitlement, now: number, locale?: string): string | null {
  const status = entitlementStatusAt(entitlement, now);
  const date = formatDate(entitlement.expiresAt, locale);
  if (status === 'plus') {
    if (entitlement.billingIssue) return PLUS_COPY.statusBilling;
    if (date === null) return PLUS_COPY.statusActive;
    return entitlement.willRenew ? `Plus is active. Renews on ${date}.` : `Plus is active until ${date}.`;
  }
  if (entitlement.status === 'plus' && date !== null) return `Plus ended on ${date}.`;
  return null;
}

export function messageText(message: PlusMessage): string | null {
  if (message === null || message === 'thanks') return null;
  return PLUS_COPY.messages[message];
}

export function isAlertMessage(message: PlusMessage): boolean {
  return ALERTS.has(message);
}

export function offerLabel(offer: PlusOffer, perMonth: string | null): string {
  if (offer.packageType === 'monthly') return `Monthly · ${offer.priceLabel} / month`;
  return perMonth === null ? `Yearly · ${offer.priceLabel} / year` : `Yearly · ${offer.priceLabel} / year (${perMonth} / month)`;
}

export function subscribeLabel(offer: PlusOffer): string {
  return `Subscribe for ${offer.priceLabel} / ${offer.packageType === 'annual' ? 'year' : 'month'}`;
}

export function savingsText(percent: number | null): string | null {
  return percent === null ? null : `Save ${percent}%`;
}
