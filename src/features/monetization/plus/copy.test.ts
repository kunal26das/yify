import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {describe, it} from 'node:test';
import {APP_NAME, PLUS_NAME} from '@/core/config/app';
import type {PlusEntitlement} from '../public/types';
import {
  billingPeriodLabel, formatDate, isAlertMessage, manageUrl, messageText, offerLabel, PLUS_COPY, safeManagementURL, savingsText, statusLine,
  subscribeLabel,
} from './copy';
import {FREE_ENTITLEMENT} from './entitlementCache';
import type {PlusOffer} from './plusMachine';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');
const NOW = Date.parse('2026-12-01T00:00:00.000Z');
const NAME_PATTERN = APP_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BARE_NO_ADS = new RegExp(String.raw`\bno ads\b(?! in (?:\$\{APP_NAME\}|${NAME_PATTERN}\b))`, 'i');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|cts|mts|cjs|mjs|js|json)$/.test(entry.name) ? [path] : [];
  });
}

function plus(overrides: Partial<PlusEntitlement> = {}): PlusEntitlement {
  return {
    ...FREE_ENTITLEMENT,
    active: true,
    status: 'plus',
    productId: 'remove_ads_monthly_web',
    store: 'rc_billing',
    expiresAt: '2027-01-15T00:00:00.000Z',
    willRenew: true,
    source: 'store',
    ...overrides,
  };
}

const MONTHLY: PlusOffer = {id: 'default:$rc_monthly', packageType: 'monthly', period: 'P1M', priceLabel: '$1.00', pricePerMonthLabel: null, priceMicros: 1_000_000, currencyCode: 'USD'};
const ANNUAL: PlusOffer = {...MONTHLY, id: 'default:$rc_annual', packageType: 'annual', period: 'P1Y', priceLabel: '$10.00', priceMicros: 10_000_000};

describe('Plus copy (C1.9)', () => {
  it('the bare "No ads" pattern flags the unqualified claim and allows the app-qualified forms', () => {
    const bare = ['No ads', 'no ads.', 'Enjoy no ads!', 'NO ADS', 'No ads, ever', 'No ads in trailers', 'No ads in the player', `No ads in ${APP_NAME}s`];
    const allowed = [
      `No ${APP_NAME} ads`, `No ads in ${APP_NAME}`, `No ads in ${APP_NAME}.`, 'No ads in ${APP_NAME}', 'No ads in ${APP_NAME}.',
      'no adsense', 'No adservice', 'piano ads', 'no_ads', 'noAds',
    ];
    for (const text of bare) assert.equal(BARE_NO_ADS.test(text), true, text);
    for (const text of allowed) assert.equal(BARE_NO_ADS.test(text), false, text);
  });

  it('never promises a bare "No ads" anywhere under src/', () => {
    const offenders = sourceFiles(join(ROOT, 'src'))
      .filter((path) => !path.endsWith(join('plus', 'copy.test.ts')))
      .filter((path) => BARE_NO_ADS.test(readFileSync(path, 'utf8')))
      .map((path) => relative(ROOT, path));
    assert.deepEqual(offenders, []);
    assert.equal(PLUS_COPY.benefits.no_ads.headline, `No ${APP_NAME} ads`);
    assert.match(PLUS_COPY.benefits.no_ads.supporting, /YouTube and streaming services may still show their own ads/);
  });

  it('the checkout disclosure and messages are the website strings', () => {
    assert.equal(PLUS_COPY.title, PLUS_NAME);
    assert.equal(PLUS_NAME, `${APP_NAME} Plus`);
    assert.equal(PLUS_COPY.disclosure, 'Renews automatically until you cancel. Cancel anytime from Manage subscription. Plus stays active until the end of the paid period.');
    assert.equal(PLUS_COPY.benefits.unlimited_lists.supporting, 'Without Plus you can keep 3 custom lists. Plus lifts the limit (fair use: up to 100 lists).');
    assert.equal(messageText('pending'), "Payment pending. Plus unlocks when the payment is confirmed. You don't need to pay again.");
    assert.equal(messageText('restore_none'), 'No Plus purchase found for this account.');
    assert.equal(messageText('thanks'), null);
    assert.equal(messageText(null), null);
    assert.equal(PLUS_COPY.messages.thanks, 'Thank you. Plus is active.');
    for (const message of ['offer_unavailable', 'restore_failed', 'purchase_failed'] as const) assert.equal(isAlertMessage(message), true);
    for (const message of ['pending', 'already_owned', 'not_granted', 'restore_none', 'thanks', null] as const) assert.equal(isAlertMessage(message), false);
  });

  it('the apps point to the website checkout, and signing in on the website starts nothing', () => {
    assert.equal(PLUS_COPY.checkoutLink, 'Get Plus on the website');
    assert.equal(PLUS_COPY.checkoutHint, `Subscribe on the website with the Google account you use in ${APP_NAME}. Plus unlocks here when you come back.`);
    assert.equal(PLUS_COPY.checkoutSignedOut, `Plus belongs to your account. Sign in here with the Google account you subscribe with to use it in ${APP_NAME}.`);
    assert.equal(PLUS_COPY.checkoutSignIn, 'Continue with Google');
    assert.match(PLUS_COPY.checkoutSignInHint, /Signing in does not start a subscription\.$/);
  });

  it('no Plus string names an app store', () => {
    const strings: string[] = [];
    const collect = (value: unknown): void => {
      if (typeof value === 'string') strings.push(value);
      else if (value !== null && typeof value === 'object') Object.values(value).forEach(collect);
    };
    collect(PLUS_COPY);
    assert.ok(strings.length > 30);
    assert.deepEqual(strings.filter((text) => /google play|play store|app store|\bstore\b/i.test(text)), []);
  });

  it('plan labels, CTA and savings', () => {
    assert.equal(offerLabel(MONTHLY, null), 'Monthly · $1.00 / month');
    assert.equal(offerLabel(ANNUAL, '$0.83'), 'Yearly · $10.00 / year ($0.83 / month)');
    assert.equal(offerLabel(ANNUAL, null), 'Yearly · $10.00 / year');
    assert.equal(subscribeLabel(MONTHLY), 'Subscribe for $1.00 / month');
    assert.equal(subscribeLabel(ANNUAL), 'Subscribe for $10.00 / year');
    assert.equal(savingsText(17), 'Save 17%');
    assert.equal(savingsText(null), null);
    assert.equal(billingPeriodLabel('P1M'), 'month');
    assert.equal(billingPeriodLabel('P3M'), '3 months');
    assert.equal(billingPeriodLabel('P1Y'), 'year');
    assert.equal(billingPeriodLabel('P0M'), null);
    assert.equal(billingPeriodLabel('monthly'), null);
    assert.equal(billingPeriodLabel(null), null);
  });

  it('status lines cover renewing, ending, billing issues, lifetime and lapsed', () => {
    assert.equal(statusLine(plus(), NOW, 'en-US'), 'Plus is active. Renews on Jan 15, 2027.');
    assert.equal(statusLine(plus({willRenew: false}), NOW, 'en-US'), 'Plus is active until Jan 15, 2027.');
    assert.equal(statusLine(plus({billingIssue: true}), NOW, 'en-US'), PLUS_COPY.statusBilling);
    assert.equal(statusLine(plus({expiresAt: null}), NOW, 'en-US'), 'Plus is active.');
    assert.equal(statusLine(plus({expiresAt: '2026-11-15T00:00:00.000Z'}), NOW, 'en-US'), 'Plus ended on Nov 15, 2026.');
    assert.equal(statusLine(FREE_ENTITLEMENT, NOW, 'en-US'), null);
    assert.equal(formatDate('nope'), null);
    assert.equal(formatDate(null), null);
  });

  it('Manage opens the management link RevenueCat reports for the account, only over https', () => {
    assert.equal(manageUrl(plus({managementUrl: 'https://billing.example.com/manage'})), 'https://billing.example.com/manage');
    assert.equal(manageUrl(plus({managementUrl: null})), null);
    assert.equal(manageUrl(plus({managementUrl: 'http://billing.example.com/manage'})), null);
    assert.equal(safeManagementURL('https://user:pw@billing.example.com/'), null);
    assert.equal(safeManagementURL('javascript:alert(1)'), null);
    assert.equal(safeManagementURL('not a url'), null);
    assert.equal(safeManagementURL(''), null);
  });
});
