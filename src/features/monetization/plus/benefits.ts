import type {PaywallPlacement} from '../public/types';

export type PlusFeature = 'no_ads' | 'unlimited_lists' | 'insights' | 'accent_themes';

export const PLUS_FEATURES: readonly PlusFeature[] = ['no_ads', 'unlimited_lists', 'insights', 'accent_themes'];

const LEADING: Readonly<Partial<Record<PaywallPlacement, PlusFeature>>> = {
  list_limit: 'unlimited_lists',
  insights: 'insights',
  accent_theme: 'accent_themes',
  ad_free_row: 'no_ads',
};

export function leadingFeature(placement: PaywallPlacement): PlusFeature | null {
  return LEADING[placement] ?? null;
}

export function orderedFeatures(placement: PaywallPlacement): PlusFeature[] {
  const lead = leadingFeature(placement);
  if (lead === null) return [...PLUS_FEATURES];
  return [lead, ...PLUS_FEATURES.filter((feature) => feature !== lead)];
}
