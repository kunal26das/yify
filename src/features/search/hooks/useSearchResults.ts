import {useInfiniteQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {CatalogFilters, MovieSummary} from '@/core/domain/catalog';
import {canonicalFilters} from '@/core/query/keys';
import {SEARCH_MIN_LENGTH, searchQueryOptions} from '@/core/query/options';
import type {ResultsState} from '../results';
import {pageItems, resultsState} from '../results';

function movieKeyOf(movie: MovieSummary): string {
  return movie.key;
}

export function useSearchResults(q: string, filters: CatalogFilters): ResultsState<MovieSummary> {
  const query = useInfiniteQuery(searchQueryOptions(q, filters));
  const normalized = normalizeSearchQuery(q);
  const items = useMemo(() => pageItems(query.data?.pages, movieKeyOf), [query.data]);
  return resultsState(query, {key: `search:${normalized}:${JSON.stringify(canonicalFilters(filters))}`, enabled: normalized.length >= SEARCH_MIN_LENGTH, items});
}
