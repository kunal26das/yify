import {useInfiniteQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {DiscoverParams} from '@/core/domain/search';
import type {TitleSummary} from '@/core/domain/title';
import {canonicalDiscover} from '@/core/query/keys';
import {discoverQueryOptions} from '@/core/query/options';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import type {ResultsState} from '../results';
import {pageItems, resultsState} from '../results';

function titleKeyOf(title: TitleSummary): string {
  return title.key;
}

export function useDiscoverResults(params: DiscoverParams): ResultsState<TitleSummary> {
  const hydrated = useHydrated();
  const query = useInfiniteQuery({...discoverQueryOptions(params), enabled: hydrated});
  const items = useMemo(() => pageItems(query.data?.pages, titleKeyOf), [query.data]);
  return resultsState(query, {key: `discover:${JSON.stringify(canonicalDiscover(params))}`, enabled: true, items});
}
