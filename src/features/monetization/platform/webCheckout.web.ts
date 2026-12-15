import type {CustomerInfo, Offering, Package, Purchases} from '@revenuecat/purchases-js';
import {offerId} from '../plus/adapter';
import type {PlusOffer} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';

const packages = new Map<string, Package>();

export function webOfferOf(offering: Offering, pkg: Package, packageType: PlusOffer['packageType']): PlusOffer {
  const price = pkg.webBillingProduct.currentPrice;
  return {
    id: offerId(offering.identifier, pkg.identifier),
    packageType,
    period: packageType === 'annual' ? 'P1Y' : 'P1M',
    priceLabel: price.formattedPrice,
    pricePerMonthLabel: null,
    priceMicros: price.amountMicros,
    currencyCode: price.currency,
  };
}

export async function loadOffers(instance: Purchases): Promise<PlusOffer[]> {
  const {current} = await instance.getOfferings();
  packages.clear();
  if (current === null) return [];
  const offers: PlusOffer[] = [];
  const candidates: [Package | null, PlusOffer['packageType']][] = [[current.monthly, 'monthly'], [current.annual, 'annual']];
  for (const [pkg, packageType] of candidates) {
    if (pkg === null) continue;
    const period = pkg.webBillingProduct.normalPeriodDuration;
    if (period !== null && period !== (packageType === 'annual' ? 'P1Y' : 'P1M')) continue;
    const offer = webOfferOf(current, pkg, packageType);
    packages.set(offer.id, pkg);
    offers.push(offer);
  }
  return offers;
}

export async function purchaseOffer(instance: Purchases, id: string): Promise<CustomerInfo> {
  const pkg = packages.get(id);
  if (pkg === undefined) throw purchaseError('product_unavailable');
  const {customerInfo} = await instance.purchase({rcPackage: pkg});
  return customerInfo;
}
