import {useMemo} from 'react';
import {useWatchlist} from '@/features/library/public/watchlist';
import {useEffectiveRegion, useResolvedRegion} from '@/features/settings/public/region';
import {useMyServices} from '@/features/settings/public/streaming';
import type {WatchlistOnServices} from '../servicesMatch';
import {availabilityEntries, matchWatchlist, sameEntries, titleKeysOf} from '../servicesMatch';
import {useAvailabilityLookup} from './useAvailabilityLookup';

export function useWatchlistOnServices(): WatchlistOnServices {
  const region = useEffectiveRegion();
  const resolved = useResolvedRegion() !== null;
  const services = useMyServices(region);
  const entries = useWatchlist(availabilityEntries, sameEntries);
  const keys = useMemo(() => titleKeysOf(entries), [entries]);
  const lookup = useAvailabilityLookup(keys, region, resolved && keys.length > 0);
  return useMemo(() => matchWatchlist(entries, lookup, services), [entries, lookup, services]);
}
