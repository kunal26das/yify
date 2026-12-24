import type {EntitlementSnapshot, PlusStore} from '../public/types';
import type {CustomerSnapshot, PlusOffer} from './plusMachine';

export interface PurchasesAdapter {
  readonly hasKey: boolean;
  identify(uid: string): Promise<CustomerSnapshot>;
  getCustomer(): Promise<CustomerSnapshot>;
  getOffers(): Promise<PlusOffer[]>;
  purchase(offerId: string): Promise<CustomerSnapshot>;
  restore(): Promise<CustomerSnapshot>;
}

export const NO_ENTITLEMENT: EntitlementSnapshot = {
  active: false,
  productId: null,
  store: null,
  expiresAt: null,
  willRenew: false,
  billingIssue: false,
  managementUrl: null,
};

export function storeOf(value: string | null | undefined): PlusStore {
  const normalized = (value ?? '').toLowerCase();
  if (normalized === 'play_store') return 'play_store';
  if (normalized === 'rc_billing') return 'rc_billing';
  return 'other';
}

export function offerId(offeringIdentifier: string, packageIdentifier: string): string {
  return `${offeringIdentifier}:${packageIdentifier}`;
}
