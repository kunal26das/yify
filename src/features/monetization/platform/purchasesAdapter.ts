import type {CustomerInfo, PurchasesOffering, PurchasesPackage} from 'react-native-purchases';
import type {EntitlementSnapshot} from '../public/types';
import {PLUS_ENTITLEMENT} from '../public/types';
import type {PurchasesAdapter} from '../plus/adapter';
import {NO_ENTITLEMENT, offerId, storeOf} from '../plus/adapter';
import type {CustomerSnapshot, PlusOffer} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';

type PurchasesModule = typeof import('react-native-purchases');
type PurchasesClient = PurchasesModule['default'];

const API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';

const listeners = new Set<(customer: CustomerSnapshot) => void>();
const packages = new Map<string, PurchasesPackage>();
let sdk: Promise<PurchasesModule> | null = null;
let configured = false;

function loadSdk(): Promise<PurchasesModule> {
  sdk ??= import('react-native-purchases').catch((error: unknown) => {
    sdk = null;
    throw error;
  });
  return sdk;
}

async function client(): Promise<PurchasesClient> {
  const rc = await loadSdk();
  if (!configured) throw purchaseError('configuration');
  return rc.default;
}

export function entitlementOf(info: CustomerInfo): EntitlementSnapshot {
  const managementUrl = info.managementURL ?? null;
  const entitlement = info.entitlements.active[PLUS_ENTITLEMENT];
  if (entitlement === undefined) return {...NO_ENTITLEMENT, managementUrl};
  return {
    active: true,
    productId: entitlement.productIdentifier,
    store: storeOf(entitlement.store),
    expiresAt: entitlement.expirationDate ?? null,
    willRenew: entitlement.willRenew,
    billingIssue: entitlement.billingIssueDetectedAt != null,
    managementUrl,
  };
}

export function offerOf(offering: PurchasesOffering, pkg: PurchasesPackage, packageType: PlusOffer['packageType']): PlusOffer {
  const phase = pkg.product.defaultOption?.fullPricePhase ?? null;
  return {
    id: offerId(offering.identifier, pkg.identifier),
    packageType,
    period: packageType === 'annual' ? 'P1Y' : 'P1M',
    priceLabel: phase?.price.formatted ?? pkg.product.priceString,
    pricePerMonthLabel: packageType === 'annual' ? pkg.product.pricePerMonthString ?? null : null,
    priceMicros: phase?.price.amountMicros ?? Math.round(pkg.product.price * 1e6),
    currencyCode: pkg.product.currencyCode,
  };
}

async function snapshot(purchases: PurchasesClient, info: CustomerInfo): Promise<CustomerSnapshot> {
  const [appUserId, anonymous] = await Promise.all([purchases.getAppUserID(), purchases.isAnonymous()]);
  return {appUserId, anonymous, entitlement: entitlementOf(info)};
}

function emit(customer: CustomerSnapshot): void {
  for (const listener of [...listeners]) {
    try {
      listener(customer);
    } catch {
      continue;
    }
  }
}

export const purchasesAdapter: PurchasesAdapter = {
  platform: 'android',
  hasKey: API_KEY.length > 0,
  async configure() {
    const rc = await loadSdk();
    const purchases = rc.default;
    if (!configured) {
      await purchases.setLogLevel(rc.LOG_LEVEL.WARN);
      purchases.configure({
        apiKey: API_KEY,
        automaticDeviceIdentifierCollectionEnabled: false,
        diagnosticsEnabled: false,
        shouldShowInAppMessagesAutomatically: true,
      });
      purchases.addCustomerInfoUpdateListener((info) => {
        snapshot(purchases, info).then(emit, () => undefined);
      });
      configured = true;
    }
    return snapshot(purchases, await purchases.getCustomerInfo());
  },
  async canMakePayments() {
    return (await client()).canMakePayments();
  },
  async identify(uid) {
    const purchases = await client();
    const previous = await snapshot(purchases, await purchases.getCustomerInfo());
    if (previous.appUserId === uid) return {previous, customer: previous};
    const {customerInfo} = await purchases.logIn(uid);
    return {previous, customer: await snapshot(purchases, customerInfo)};
  },
  async resetIdentity() {
    const purchases = await client();
    if (await purchases.isAnonymous()) return snapshot(purchases, await purchases.getCustomerInfo());
    return snapshot(purchases, await purchases.logOut());
  },
  async getCustomer(fresh) {
    const purchases = await client();
    if (fresh) await purchases.invalidateCustomerInfoCache();
    return snapshot(purchases, await purchases.getCustomerInfo());
  },
  async getOffers() {
    const purchases = await client();
    const {current} = await purchases.getOfferings();
    packages.clear();
    if (current === null) return [];
    const offers: PlusOffer[] = [];
    const candidates: [PurchasesPackage | null, PlusOffer['packageType']][] = [[current.monthly, 'monthly'], [current.annual, 'annual']];
    for (const [pkg, packageType] of candidates) {
      if (pkg === null) continue;
      const offer = offerOf(current, pkg, packageType);
      packages.set(offer.id, pkg);
      offers.push(offer);
    }
    return offers;
  },
  async purchase(id) {
    const purchases = await client();
    const pkg = packages.get(id);
    if (pkg === undefined) throw purchaseError('product_unavailable');
    const {customerInfo} = await purchases.purchasePackage(pkg);
    return snapshot(purchases, customerInfo);
  },
  async restore() {
    const purchases = await client();
    return snapshot(purchases, await purchases.restorePurchases());
  },
  onCustomerUpdate(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async setAnalyticsInstanceId(id) {
    if (!configured) return;
    await (await client()).setFirebaseAppInstanceID(id);
  },
};
