import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {exportJWK, generateKeyPair, SignJWT} from 'jose';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import {createAvailabilityAccessHandler} from './availabilityAccess';

const NOW = Date.parse('2026-09-12T00:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PROJECT = 'yify-2da67';
const UID = 'pilot-user';
const PRODUCT = 'prod4a474db633';
const ENVIRONMENT = {
  AVAILABILITY_ALERTS_PILOT_ENABLED: 'true', TMDB_COMMERCIAL_LICENSE_CONFIRMED: 'true', AVAILABILITY_ALERTS_PILOT_UIDS: UID,
  YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: PROJECT, YIFY_SUBSCRIBER_REVENUECAT_API_KEY: 'sk_testprivatecredential0123456789',
  YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: PRODUCT,
};
const SUBSCRIPTION = {
  object: 'subscription', id: 'sub-test', customer_id: UID, product_id: PRODUCT, environment: 'production', store: 'rc_billing',
  gives_access: true, status: 'active', starts_at: NOW - DAY, current_period_starts_at: NOW - DAY, ends_at: NOW + DAY,
  entitlements: {object: 'list', items: [{object: 'entitlement', state: 'active', id: 'entl2b0b9c6396', lookup_key: 'remove_ads', project_id: 'proj8b6ff243'}]},
};

const pair = await generateKeyPair('RS256');
const key = {...await exportJWK(pair.publicKey), kid: 'google-primary', alg: 'RS256', use: 'sig'};

let clock: FakeClock;
let realFetch: typeof fetch;

beforeEach(() => {
  clock = installFakeClock(NOW);
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => new URL(String(input)).hostname === 'www.googleapis.com'
    ? Response.json({keys: [key]})
    : Response.json({object: 'list', items: [SUBSCRIPTION], next_page: null});
});

afterEach(() => {
  globalThis.fetch = realFetch;
  clock.restore();
});

function token(at: number): Promise<string> {
  const seconds = Math.floor(at / 1000);
  return new SignJWT({sub: UID, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, iat: seconds - 30, auth_time: seconds - 60, exp: seconds + 3600})
    .setProtectedHeader({alg: 'RS256', kid: key.kid}).sign(pair.privateKey);
}

async function ask(handle: (request: Request) => Promise<Response>, signed: string): Promise<[number, unknown]> {
  const response = await handle(new Request('https://yify.expo.app/api/availability-alerts/status', {headers: {Authorization: `Bearer ${signed}`}}));
  return [response.status, await response.json()];
}

test('the availability check reads token and subscription times on the injected server clock at each request', async () => {
  const handle = createAvailabilityAccessHandler({environment: () => ENVIRONMENT});
  const signed = await token(NOW);
  assert.deepEqual(await ask(handle, signed), [200, {enabled: true, titleLimit: 20}]);
  await clock.advance(2 * HOUR);
  assert.deepEqual(await ask(handle, signed), [401, {enabled: false, titleLimit: 20}]);
  await clock.advance(2 * DAY);
  assert.deepEqual(await ask(handle, await token(NOW + 2 * HOUR + 2 * DAY)), [403, {enabled: false, titleLimit: 20}]);
});
