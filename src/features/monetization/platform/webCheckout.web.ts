import type {CustomerInfo, Offering, Package, Purchases} from '@revenuecat/purchases-js';
import {offerId} from '../plus/adapter';
import type {PlusOffer} from '../plus/plusMachine';
import {purchaseError} from '../plus/purchaseErrors';

export const OFFERING_PLACEMENT = 'settings_supporter';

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
  const offering = await instance.getCurrentOfferingForPlacement(OFFERING_PLACEMENT);
  packages.clear();
  if (offering === null) return [];
  const offers: PlusOffer[] = [];
  const candidates: [Package | null, PlusOffer['packageType']][] = [[offering.monthly, 'monthly'], [offering.annual, 'annual']];
  for (const [pkg, packageType] of candidates) {
    if (pkg === null) continue;
    const period = pkg.webBillingProduct.normalPeriodDuration;
    if (period !== null && period !== (packageType === 'annual' ? 'P1Y' : 'P1M')) continue;
    const offer = webOfferOf(offering, pkg, packageType);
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
