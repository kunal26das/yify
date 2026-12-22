import {useInfiniteQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {CatalogFilters, MovieSummary} from '@/core/domain/catalog';
import {canonicalFilters} from '@/core/query/keys';
import {discoverQueryOptions} from '@/core/query/options';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import type {ResultsState} from '../results';
import {pageItems, resultsState} from '../results';

function movieKeyOf(movie: MovieSummary): string {
  return movie.key;
}

export function useDiscoverResults(filters: CatalogFilters): ResultsState<MovieSummary> {
  const hydrated = useHydrated();
  const query = useInfiniteQuery({...discoverQueryOptions(filters), enabled: hydrated});
  const items = useMemo(() => pageItems(query.data?.pages, movieKeyOf), [query.data]);
  return resultsState(query, {key: `discover:${JSON.stringify(canonicalFilters(filters))}`, enabled: true, items});
}
