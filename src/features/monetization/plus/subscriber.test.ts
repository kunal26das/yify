import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {NO_ENTITLEMENT} from './adapter';
import {subscriberEntitlement} from './subscriber';

const NOW = Date.parse('2026-12-23T00:00:00.000Z');
const MANAGE = 'https://pay.rev.cat/manage/abc';

function body(subscriber: Record<string, unknown>, request: Record<string, unknown> = {request_date_ms: NOW}): unknown {
  return {...request, subscriber: {entitlements: {}, subscriptions: {}, non_subscriptions: {}, management_url: null, ...subscriber}};
}

function web(extra: Record<string, unknown> = {}, expires: string | null = '2027-01-23T00:00:00Z'): unknown {
  return body({
    management_url: MANAGE,
    entitlements: {remove_ads: {expires_date: expires, product_identifier: 'remove_ads_monthly_web', purchase_date: '2026-12-23T00:00:00Z', grace_period_expires_date: null}},
    subscriptions: {remove_ads_monthly_web: {store: 'rc_billing', expires_date: expires, unsubscribe_detected_at: null, billing_issues_detected_at: null, ...extra}},
  });
}

describe('RevenueCat subscriber entitlement', () => {
  it('reads an active web subscription bought through the website checkout', () => {
    assert.deepEqual(subscriberEntitlement(web(), NOW), {
      active: true,
      productId: 'remove_ads_monthly_web',
      store: 'rc_billing',
      expiresAt: '2027-01-23T00:00:00.000Z',
      willRenew: true,
      billingIssue: false,
      managementUrl: MANAGE,
    });
  });

  it('keeps reading earlier store subscriptions with their own management link', () => {
    const play = body({
      management_url: 'https://example.com/subscriptions',
      entitlements: {remove_ads: {expires_date: '2027-01-02T00:00:00Z', product_identifier: 'remove_ads_monthly'}},
      subscriptions: {remove_ads_monthly: {store: 'play_store', expires_date: '2027-01-02T00:00:00Z', unsubscribe_detected_at: null, billing_issues_detected_at: null}},
    });
    const entitlement = subscriberEntitlement(play, NOW);
    assert.equal(entitlement.active, true);
    assert.equal(entitlement.store, 'play_store');
    assert.equal(entitlement.managementUrl, 'https://example.com/subscriptions');
  });

  it('reports cancellations, billing issues and promotional grants without a renewal', () => {
    assert.equal(subscriberEntitlement(web({unsubscribe_detected_at: '2026-12-24T00:00:00Z'}), NOW).willRenew, false);
    const billing = subscriberEntitlement(web({billing_issues_detected_at: '2026-12-22T00:00:00Z'}), NOW);
    assert.equal(billing.active, true);
    assert.equal(billing.billingIssue, true);
    assert.equal(billing.willRenew, false);
    const promo = subscriberEntitlement(web({store: 'promotional'}), NOW);
    assert.equal(promo.store, 'other');
    assert.equal(promo.willRenew, false);
  });

  it('a lifetime purchase never expires and takes the latest non-subscription purchase', () => {
    const lifetime = body({
      entitlements: {remove_ads: {expires_date: null, product_identifier: 'remove_ads_lifetime'}},
      non_subscriptions: {remove_ads_lifetime: [{store: 'app_store'}, {store: 'rc_billing'}]},
    });
    assert.deepEqual(subscriberEntitlement(lifetime, NOW), {
      active: true, productId: 'remove_ads_lifetime', store: 'rc_billing', expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null,
    });
  });

  it('an expired entitlement is free and keeps the management link, judged by the server request time', () => {
    assert.deepEqual(subscriberEntitlement(web({}, '2026-12-22T00:00:00Z'), NOW), {...NO_ENTITLEMENT, managementUrl: MANAGE});
    const late = {...(web() as Record<string, unknown>), request_date_ms: Date.parse('2027-02-01T00:00:00Z')};
    assert.equal(subscriberEntitlement(late, NOW).active, false);
    const dated = {...(web() as Record<string, unknown>), request_date_ms: undefined, request_date: '2027-02-01T00:00:00Z'};
    assert.equal(subscriberEntitlement(dated, NOW).active, false);
    const undated = {...(web({}, '2026-12-23T12:00:00Z') as Record<string, unknown>), request_date_ms: undefined};
    assert.equal(subscriberEntitlement(undated, NOW).active, true);
    assert.equal(subscriberEntitlement(undated, Date.parse('2026-12-24T00:00:00Z')).active, false);
  });

  it('ignores other entitlements, unknown products and unreadable dates', () => {
    assert.deepEqual(subscriberEntitlement(body({}), NOW), NO_ENTITLEMENT);
    const other = body({entitlements: {pro: {expires_date: null, product_identifier: 'x'}}, subscriptions: {x: {store: 'rc_billing'}}});
    assert.deepEqual(subscriberEntitlement(other, NOW), NO_ENTITLEMENT);
    const orphan = body({entitlements: {remove_ads: {expires_date: null, product_identifier: 'gone'}}});
    assert.deepEqual(subscriberEntitlement(orphan, NOW), NO_ENTITLEMENT);
    assert.equal(subscriberEntitlement(web({}, 'soon'), NOW).active, false);
    const noProduct = body({entitlements: {remove_ads: {expires_date: null}}});
    assert.deepEqual(subscriberEntitlement(noProduct, NOW), NO_ENTITLEMENT);
  });

  it('a body without a subscriber is an error', () => {
    for (const value of [null, 'nope', [], {}, {subscriber: null}, {subscriber: []}]) {
      assert.throws(() => subscriberEntitlement(value, NOW), (error: {code?: string}) => error.code === 'unknown');
    }
  });
});
