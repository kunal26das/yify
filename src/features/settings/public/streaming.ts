import {useQuery} from '@tanstack/react-query';
import {useCallback} from 'react';
import type {Preferences} from '@/core/domain/preferences';
import type {CatalogProvider, MyServices, Region, RegionCode} from '@/core/domain/providers';
import {providersQueryOptions, regionsQueryOptions} from '@/core/query/options';
import {useSnapshotQuery} from '@/core/query/useSnapshotQuery';
import {getPreferences, savePreference, usePreferences} from './preferences';

type Status = 'loading' | 'ready' | 'error';

export const MAX_SERVICES_PER_REGION = 64;
const MAX_PROVIDER_ID = 999999;

const NO_REGIONS: readonly Region[] = [];
const NO_PROVIDERS: readonly CatalogProvider[] = [];
const NO_SERVICES: readonly number[] = [];

function statusOf(hasData: boolean, isError: boolean): Status {
  if (hasData) return 'ready';
  return isError ? 'error' : 'loading';
}

export function useRegions(): {regions: readonly Region[]; status: Status; retry(): void} {
  const query = useSnapshotQuery(regionsQueryOptions());
  return {
    regions: query.data ?? NO_REGIONS,
    status: statusOf(query.data !== undefined, query.isError),
    retry: () => {
      void query.refetch();
    },
  };
}

export function useProviderCatalog(region: RegionCode): {providers: readonly CatalogProvider[]; status: Status; retry(): void} {
  const query = useQuery(providersQueryOptions(region));
  return {
    providers: query.data ?? NO_PROVIDERS,
    status: statusOf(query.data !== undefined, query.isError),
    retry: () => {
      void query.refetch();
    },
  };
}

export function useMyServices(region: RegionCode): readonly number[] {
  const select = useCallback((preferences: Preferences) => preferences.services[region] ?? NO_SERVICES, [region]);
  return usePreferences(select);
}

export function cleanServiceIds(providerIds: readonly number[]): number[] {
  const ids: number[] = [];
  for (const id of providerIds) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_PROVIDER_ID || ids.includes(id)) continue;
    ids.push(id);
  }
  return ids;
}

export function servicesWith(services: MyServices, region: RegionCode, providerIds: readonly number[]): MyServices {
  const next: MyServices = {...services};
  const ids = cleanServiceIds(providerIds);
  if (ids.length === 0) delete next[region];
  else next[region] = ids;
  return next;
}

export function saveMyServices(region: RegionCode, providerIds: readonly number[]): boolean {
  const ids = cleanServiceIds(providerIds);
  if (ids.length > MAX_SERVICES_PER_REGION) return false;
  const next = servicesWith(getPreferences().services, region, ids);
  return savePreference('services', next) || (getPreferences().services[region] ?? []).join(',') === ids.join(',');
}

export function setMyServices(region: RegionCode, providerIds: readonly number[]): void {
  saveMyServices(region, providerIds);
}
