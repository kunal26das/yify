import {useInfiniteQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {RegionCode} from '@/core/domain/providers';
import type {DiscoverParams} from '@/core/domain/search';
import type {TitleSummary} from '@/core/domain/title';
import {discoverQueryOptions} from '@/core/query/options';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {useMyServices} from '@/features/settings/public/streaming';
import type {QueryStatus} from '../homeSections';
import {SERVICE_MONETIZATION} from '../homeSections';

export interface ServicesRailState {
  region: RegionCode;
  services: readonly number[];
  enabled: boolean;
  items: readonly TitleSummary[];
  status: QueryStatus;
  retry(): void;
}

const NO_ITEMS: readonly TitleSummary[] = [];

export function servicesDiscoverParams(services: readonly number[], region: RegionCode): DiscoverParams {
  return {
    type: 'movie',
    genres: [],
    providers: [...services],
    monetization: [...SERVICE_MONETIZATION],
    region,
    sort: 'popular',
    yearFrom: null,
    yearTo: null,
    ratingMin: null,
    language: null,
  };
}

export function useServicesRail(): ServicesRailState {
  const region = useEffectiveRegion();
  const services = useMyServices(region);
  const hydrated = useHydrated();
  const enabled = hydrated && services.length > 0;
  const options = useMemo(() => discoverQueryOptions(servicesDiscoverParams(services, region)), [services, region]);
  const query = useInfiniteQuery({...options, enabled});
  const items = enabled ? query.data?.pages[0]?.results ?? NO_ITEMS : NO_ITEMS;
  let status: QueryStatus = 'loading';
  if (enabled && query.data !== undefined) status = 'ready';
  else if (enabled && query.isError) status = 'error';
  const {refetch} = query;
  return {
    region,
    services,
    enabled,
    items,
    status,
    retry: () => {
      void refetch();
    },
  };
}
