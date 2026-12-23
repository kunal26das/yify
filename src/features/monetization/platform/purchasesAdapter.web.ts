import type {CustomerInfo, Purchases} from '@revenuecat/purchases-js';
import type {EntitlementSnapshot} from '../public/types';
import {PLUS_ENTITLEMENT} from '../public/types';
import type {PurchasesAdapter} from '../plus/adapter';
import {NO_ENTITLEMENT, storeOf} from '../plus/adapter';
import type {CustomerSnapshot} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';
import type {WebBilling, WebBillingKeys} from './webBilling';
import {webBilling} from './webBilling';

type WebSdk = typeof import('@revenuecat/purchases-js');

const KEYS: WebBillingKeys = {
  production: process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY,
  sandbox: process.env.EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY,
};

let sdk: Promise<WebSdk> | null = null;
let instance: Purchases | null = null;

function loadSdk(): Promise<WebSdk> {
  sdk ??= import('@revenuecat/purchases-js').catch((error: unknown) => {
    sdk = null;
    throw error;
  });
  return sdk;
}

function billing(): WebBilling {
  return webBilling(KEYS, typeof location === 'undefined' ? null : location.hostname);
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

function snapshot(appUserId: string, info: CustomerInfo): CustomerSnapshot {
  return {appUserId, entitlement: webEntitlementOf(info)};
}

async function readCurrent(): Promise<CustomerSnapshot> {
  const client = current();
  return snapshot(client.getAppUserId(), await client.getCustomerInfo());
}

export const purchasesAdapter: PurchasesAdapter = {
  get hasKey() {
    return billing().apiKey !== '';
  },
  async identify(uid) {
    const {apiKey} = billing();
    if (apiKey === '') throw purchaseError('configuration');
    const {Purchases: Client} = await loadSdk();
    let info: CustomerInfo;
    if (instance === null) {
      instance = Client.configure({apiKey, appUserId: uid, flags: {collectAnalyticsEvents: false, autoCollectUTMAsMetadata: false}});
      info = await instance.getCustomerInfo();
    } else if (instance.getAppUserId() !== uid) {
      info = await instance.changeUser(uid);
    } else {
      info = await instance.getCustomerInfo();
    }
    return snapshot(uid, info);
  },
  getCustomer: readCurrent,
  async getOffers() {
    if (!billing().checkout) return [];
    const client = current();
    const {loadOffers} = await import('./webCheckout.web');
    return loadOffers(client);
  },
  async purchase(id) {
    if (!billing().checkout) throw purchaseError('not_allowed');
    const client = current();
    const {purchaseOffer} = await import('./webCheckout.web');
    return snapshot(client.getAppUserId(), await purchaseOffer(client, id));
  },
  restore: readCurrent,
};
