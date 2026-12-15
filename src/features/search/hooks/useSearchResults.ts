import {useInfiniteQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {SearchResult, SearchType} from '@/core/domain/search';
import {SEARCH_MIN_LENGTH, searchQueryOptions} from '@/core/query/options';
import type {ResultsState} from '../results';
import {pageItems, resultsState} from '../results';

export function searchResultKey(result: SearchResult): string {
  return result.kind === 'title' ? result.title.key : result.person.key;
}

export function useSearchResults(q: string, type: SearchType): ResultsState<SearchResult> {
  const query = useInfiniteQuery(searchQueryOptions(q, type));
  const normalized = normalizeSearchQuery(q);
  const items = useMemo(() => pageItems(query.data?.pages, searchResultKey), [query.data]);
  return resultsState(query, {key: `search:${type}:${normalized}`, enabled: normalized.length >= SEARCH_MIN_LENGTH, items});
}
