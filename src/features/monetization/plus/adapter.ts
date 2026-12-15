import type {EntitlementSnapshot, PlusStore} from '../public/types';
import type {CustomerSnapshot, PlusOffer} from './plusMachine';

export interface PurchasesAdapter {
  readonly platform: 'android' | 'web';
  readonly hasKey: boolean;
  configure(): Promise<CustomerSnapshot>;
  canMakePayments(): Promise<boolean>;
  identify(uid: string): Promise<{previous: CustomerSnapshot | null; customer: CustomerSnapshot}>;
  resetIdentity(): Promise<CustomerSnapshot>;
  getCustomer(fresh: boolean): Promise<CustomerSnapshot>;
  getOffers(): Promise<PlusOffer[]>;
  purchase(offerId: string): Promise<CustomerSnapshot>;
  restore(): Promise<CustomerSnapshot>;
  onCustomerUpdate(listener: (customer: CustomerSnapshot) => void): () => void;
  setAnalyticsInstanceId(id: string | null): Promise<void>;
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
