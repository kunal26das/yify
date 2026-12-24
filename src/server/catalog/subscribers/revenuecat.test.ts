import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SubscriberAccessError} from './errors';
import {verifyRecurringSubscription} from './revenuecat';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');
const UID = 'firebase-user-contract';
const PRODUCT = 'prod4a474db633';
const API_KEY = 'sk_contracttestcredential000000';

const SUPPORTER_ENTITLEMENT = {
  object: 'entitlement',
  project_id: 'proj8b6ff243',
  id: 'entl2b0b9c6396',
  lookup_key: 'remove_ads',
  display_name: 'Supporter',
  created_at: 1785196023124,
  state: 'active',
};

function documentedSubscription(entitlement: Record<string, unknown> = SUPPORTER_ENTITLEMENT) {
  return {
    object: 'subscription',
    id: 'sub1ab2c3d4e5',
    customer_id: UID,
    original_customer_id: UID,
    product_id: PRODUCT,
    starts_at: NOW - 20 * 86_400_000,
    current_period_starts_at: NOW - 86_400_000,
    current_period_ends_at: NOW + 29 * 86_400_000,
    ends_at: NOW + 29 * 86_400_000,
    gives_access: true,
    pending_payment: false,
    auto_renewal_status: 'will_renew',
    status: 'active',
    total_revenue_in_usd: {currency: 'USD', gross: 1, commission: 0.15, tax: 0, proceeds: 0.85},
    presented_offering_id: 'ofrng79abbf96a9',
    entitlements: {
      object: 'list',
      items: [entitlement],
      next_page: null,
      url: '/v2/projects/proj8b6ff243/subscriptions/sub1ab2c3d4e5/entitlements',
    },
    environment: 'production',
    store: 'play_store',
    store_subscription_identifier: 'GPA.0000-0000-0000-00000',
    ownership: 'purchased',
    pending_changes: null,
    country: 'IN',
    management_url: 'https://play.google.com/store/account/subscriptions',
  };
}

function documentedList(items: unknown[]) {
  return {object: 'list', items, next_page: null, url: `/v2/projects/proj8b6ff243/customers/${UID}/subscriptions`};
}

async function verify(items: unknown[]) {
  const urls: URL[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    urls.push(new URL(String(input)));
    return Response.json(documentedList(items));
  }) as typeof fetch;
  const work = verifyRecurringSubscription(UID, {apiKey: API_KEY, productIds: new Set([PRODUCT]), fetch: fetcher, now: () => NOW, timeoutMs: 5000}, new AbortController().signal);
  return {work, urls};
}

async function refused(work: Promise<void>) {
  await assert.rejects(work, (error: unknown) => error instanceof SubscriberAccessError && error.status === 403);
}

test('a ListSubscriptions payload in the documented API v2 format, with the entitlement as the project returns it, grants access', async () => {
  const {work, urls} = await verify([documentedSubscription()]);
  await work;
  assert.equal(urls.length, 1);
  assert.equal(urls[0].origin, 'https://api.revenuecat.com');
  assert.equal(urls[0].pathname, `/v2/projects/8b6ff243/customers/${UID}/subscriptions`);
  assert.equal(urls[0].searchParams.get('environment'), 'production');
});

test('the entitlement must carry the prefixed project id; the dashboard form v1 compared against no longer matches', async () => {
  const {work} = await verify([documentedSubscription({...SUPPORTER_ENTITLEMENT, project_id: '8b6ff243'})]);
  await refused(work);
  for (const project_id of ['proj00000000', 'PROJ8B6FF243', '', null]) {
    const other = await verify([documentedSubscription({...SUPPORTER_ENTITLEMENT, project_id})]);
    await refused(other.work);
  }
});

test('the entitlement lookup key must be remove_ads; an entitlement from another lookup key never grants access', async () => {
  for (const lookup_key of ['premium', 'REMOVE_ADS', '', undefined]) {
    const {work} = await verify([documentedSubscription({...SUPPORTER_ENTITLEMENT, lookup_key})]);
    await refused(work);
  }
  const {work} = await verify([documentedSubscription({...SUPPORTER_ENTITLEMENT, state: 'archived'})]);
  await refused(work);
});
