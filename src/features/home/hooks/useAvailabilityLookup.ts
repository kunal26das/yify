import type {UseQueryResult} from '@tanstack/react-query';
import {useQueries} from '@tanstack/react-query';
import {useCallback, useMemo} from 'react';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionAvailability, RegionCode} from '@/core/domain/providers';
import {availabilityQueryOptions} from '@/core/query/options';
import type {AvailabilityLookup} from '../servicesMatch';

export function useAvailabilityLookup(keys: readonly TitleKey[], region: RegionCode, enabled: boolean): AvailabilityLookup {
  const queries = useMemo(
    () => keys.map((key) => ({...availabilityQueryOptions(region, key), enabled})),
    [keys, region, enabled],
  );
  const combine = useCallback((results: UseQueryResult<RegionAvailability | null>[]): AvailabilityLookup => {
    const byKey = new Map<TitleKey, RegionAvailability | null>();
    let pending = 0;
    let failed = 0;
    let updatedAt: number | null = null;
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      if (result.data !== undefined) {
        byKey.set(keys[index], result.data);
        updatedAt = updatedAt === null ? result.dataUpdatedAt : Math.min(updatedAt, result.dataUpdatedAt);
      } else if (result.isError) {
        failed += 1;
      } else {
        pending += 1;
      }
    }
    return {byKey, pending, failed, updatedAt};
  }, [keys]);
  return useQueries({queries, combine});
}
