import type {CustomerInfo, Purchases} from '@revenuecat/purchases-js';
import type {EntitlementSnapshot} from '../public/types';
import {PLUS_ENTITLEMENT} from '../public/types';
import type {PurchasesAdapter} from '../plus/adapter';
import {NO_ENTITLEMENT, storeOf} from '../plus/adapter';
import {WEB_CHECKOUT} from '../plus/mode';
import type {CustomerSnapshot} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';

type WebSdk = typeof import('@revenuecat/purchases-js');

const API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY ?? '';

let sdk: Promise<WebSdk> | null = null;
let instance: Purchases | null = null;
let last: CustomerSnapshot | null = null;

function loadSdk(): Promise<WebSdk> {
  sdk ??= import('@revenuecat/purchases-js').catch((error: unknown) => {
    sdk = null;
    throw error;
  });
  return sdk;
}

function checkoutModule(): Promise<typeof import('./webCheckout.web')> {
  return process.env.EXPO_PUBLIC_WEB_CHECKOUT === '1' ? import('./webCheckout.web') : Promise.reject(purchaseError('configuration'));
}

function current(): Purchases {
  if (instance === null) throw purchaseError('configuration');
  return instance;
}

export function webEntitlementOf(info: CustomerInfo): EntitlementSnapshot {
  const managementUrl = info.managementURL ?? null;
  const entitlement = info.entitlements.active[PLUS_ENTITLEMENT];
  if (entitlement === undefined) return {...NO_ENTITLEMENT, managementUrl};
  return {
    active: true,
    productId: entitlement.productIdentifier,
    store: storeOf(entitlement.store),
    expiresAt: entitlement.expirationDate?.toISOString() ?? null,
    willRenew: entitlement.willRenew,
    billingIssue: entitlement.billingIssueDetectedAt !== null,
    managementUrl,
  };
}

function remember(appUserId: string, info: CustomerInfo): CustomerSnapshot {
  last = {appUserId, anonymous: false, entitlement: webEntitlementOf(info)};
  return last;
}

export const purchasesAdapter: PurchasesAdapter = {
  platform: 'web',
  hasKey: API_KEY.length > 0,
  configure() {
    return Promise.reject(purchaseError('configuration'));
  },
  canMakePayments() {
    return Promise.resolve(WEB_CHECKOUT);
  },
  async identify(uid) {
    const {Purchases: Client} = await loadSdk();
    let info: CustomerInfo;
    if (instance === null) {
      instance = Client.configure({apiKey: API_KEY, appUserId: uid, flags: {collectAnalyticsEvents: false, autoCollectUTMAsMetadata: false}});
      info = await instance.getCustomerInfo();
    } else if (instance.getAppUserId() !== uid) {
      info = await instance.changeUser(uid);
    } else {
      info = await instance.getCustomerInfo();
    }
    return {previous: null, customer: remember(uid, info)};
  },
  resetIdentity() {
    return Promise.resolve(last ?? {appUserId: '', anonymous: true, entitlement: NO_ENTITLEMENT});
  },
  async getCustomer() {
    const client = current();
    return remember(client.getAppUserId(), await client.getCustomerInfo());
  },
  async getOffers() {
    if (!WEB_CHECKOUT) return [];
    const checkout = await checkoutModule();
    return checkout.loadOffers(current());
  },
  async purchase(id) {
    const client = current();
    const checkout = await checkoutModule();
    return remember(client.getAppUserId(), await checkout.purchaseOffer(client, id));
  },
  async restore() {
    const client = current();
    return remember(client.getAppUserId(), await client.getCustomerInfo());
  },
  onCustomerUpdate() {
    return () => undefined;
  },
  setAnalyticsInstanceId() {
    return Promise.resolve();
  },
};
