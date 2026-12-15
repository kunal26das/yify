import type {PaywallPlacement} from '../public/types';
import type {PlusMode} from './mode';

export type PlusFeature = 'no_ads' | 'unlimited_lists' | 'insights' | 'accent_themes';

export const PLUS_FEATURES: readonly PlusFeature[] = ['no_ads', 'unlimited_lists', 'insights', 'accent_themes'];

const LEADING: Readonly<Partial<Record<PaywallPlacement, PlusFeature>>> = {
  list_limit: 'unlimited_lists',
  insights: 'insights',
  accent_theme: 'accent_themes',
  ad_free_row: 'no_ads',
};

export function featuresFor(mode: PlusMode): PlusFeature[] {
  return PLUS_FEATURES.filter((feature) => feature !== 'no_ads' || mode === 'store');
}

export function leadingFeature(placement: PaywallPlacement): PlusFeature | null {
  return LEADING[placement] ?? null;
}

export function orderedFeatures(mode: PlusMode, placement: PaywallPlacement): PlusFeature[] {
  const features = featuresFor(mode);
  const lead = leadingFeature(placement);
  if (lead === null || !features.includes(lead)) return features;
  return [lead, ...features.filter((feature) => feature !== lead)];
}
