import type {PaywallPlacement} from '../public/types';

const SOURCE = /^[a-z_]{1,40}$/;

const PLACEMENTS: ReadonlySet<string> = new Set<PaywallPlacement>([
  'you_card', 'plus_route', 'list_limit', 'insights', 'ad_free_row', 'accent_theme',
]);

export function placementFromSource(source: string | readonly string[] | undefined): PaywallPlacement {
  const value = typeof source === 'string' ? source : source?.[0];
  if (value === undefined || !SOURCE.test(value) || !PLACEMENTS.has(value)) return 'plus_route';
  return value as PaywallPlacement;
}
