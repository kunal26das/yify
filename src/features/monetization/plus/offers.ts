import type {PlusOffer} from './plusMachine';

export const MIN_SAVINGS_PERCENT = 5;

const ORDER: Readonly<Record<PlusOffer['packageType'], number>> = {monthly: 0, annual: 1};

export function orderOffers(offers: readonly PlusOffer[]): PlusOffer[] {
  return offers
    .map((offer, index) => ({offer, index}))
    .sort((a, b) => ORDER[a.offer.packageType] - ORDER[b.offer.packageType] || a.index - b.index)
    .map(({offer}) => offer);
}

export function defaultOfferId(offers: readonly PlusOffer[]): string | null {
  const ordered = orderOffers(offers);
  return ordered.find((offer) => offer.packageType === 'monthly')?.id ?? ordered[0]?.id ?? null;
}

export function selectedOfferId(offers: readonly PlusOffer[], chosen: string | null): string | null {
  if (chosen !== null && offers.some((offer) => offer.id === chosen)) return chosen;
  return defaultOfferId(offers);
}

export function findOffer(offers: readonly PlusOffer[], packageType: PlusOffer['packageType']): PlusOffer | null {
  return offers.find((offer) => offer.packageType === packageType) ?? null;
}

export function savingsPercent(monthly: PlusOffer | null, annual: PlusOffer | null): number | null {
  if (monthly === null || annual === null || monthly.currencyCode !== annual.currencyCode) return null;
  if (!(monthly.priceMicros > 0) || !(annual.priceMicros > 0)) return null;
  const percent = Math.round((1 - annual.priceMicros / (12 * monthly.priceMicros)) * 100);
  return percent >= MIN_SAVINGS_PERCENT ? percent : null;
}

export function offersSavings(offers: readonly PlusOffer[]): number | null {
  return savingsPercent(findOffer(offers, 'monthly'), findOffer(offers, 'annual'));
}

export function perMonthLabel(offer: PlusOffer, locale?: string): string | null {
  if (offer.packageType !== 'annual') return null;
  if (offer.pricePerMonthLabel !== null && offer.pricePerMonthLabel.trim() !== '') return offer.pricePerMonthLabel;
  if (!(offer.priceMicros > 0)) return null;
  try {
    return new Intl.NumberFormat(locale, {style: 'currency', currency: offer.currencyCode}).format(offer.priceMicros / 12e6);
  } catch {
    return null;
  }
}
