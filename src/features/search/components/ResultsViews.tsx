import type {ReactNode, Ref} from 'react';
import {useEffect, useMemo} from 'react';
import type {FlatList} from 'react-native';
import {View} from 'react-native';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {CatalogFilters, MovieSummary} from '@/core/domain/catalog';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {track} from '@/core/platform/telemetry/events';
import {SEARCH_MIN_LENGTH} from '@/core/query/options';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {PosterGrid} from '@/core/ui/components/PosterGrid';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {SEARCH_COPY, searchEmptyTitle} from '../copy';
import {useAnnouncement} from '../hooks/useAnnouncement';
import {useDiscoverResults} from '../hooks/useDiscoverResults';
import {useSearchResults} from '../hooks/useSearchResults';
import {ResultCountRegion} from '../platform/ResultCountRegion';
import type {ResultsState} from '../results';
import {StatusFallback} from './ResultStates';

interface SharedProps {
  filters: CatalogFilters;
  filtered: boolean;
  header: ReactNode;
  watched: ReadonlySet<string>;
  onOpenTitle: (item: MediaCardItem) => void;
  scrollRef: Ref<FlatList<MediaCardItem>>;
}

function useRefreshFailure(failed: boolean): void {
  useEffect(() => {
    if (failed) showSnackbar({message: SEARCH_COPY.refreshError, duration: 'short', key: 'search-refresh'});
  }, [failed]);
}

function gridStatus<T>(results: ResultsState<T>): 'loading' | 'ready' | 'error' {
  if (results.status === 'loading') return 'loading';
  return results.loadMoreFailed && results.items.length > 0 ? 'error' : 'ready';
}

function movieItems(movies: readonly MovieSummary[]): MediaCardItem[] {
  return movies.map((title) => ({kind: 'title', title}));
}

function ResultsGrid({results, header, empty, watched, onOpenTitle, scrollRef}: {
  results: ResultsState<MovieSummary>;
  header: ReactNode;
  empty: ReactNode;
  watched: ReadonlySet<string>;
  onOpenTitle: (item: MediaCardItem) => void;
  scrollRef: Ref<FlatList<MediaCardItem>>;
}) {
  const items = useMemo(() => movieItems(results.items), [results.items]);
  return (
    <View dataSet={{searchResults: ''}} style={{flex: 1}}>
      <PosterGrid
        items={items}
        surface="search"
        status={gridStatus(results)}
        hasMore={results.hasMore}
        loadingMore={results.loadingMore}
        onLoadMore={results.loadMore}
        onRetry={results.retry}
        onOpen={onOpenTitle}
        header={header}
        empty={<StatusFallback status={results.status} onRetry={results.retry} empty={empty}/>}
        watchedKeys={watched}
        scrollRef={scrollRef}
      />
    </View>
  );
}

export interface SearchResultsViewProps extends SharedProps {
  q: string;
}

export function SearchResultsView({q, filters, filtered, header, watched, onOpenTitle, scrollRef}: SearchResultsViewProps) {
  const results = useSearchResults(q, filters);
  const announcement = useAnnouncement(results.settledKey, results.total);
  const queryLength = normalizeSearchQuery(q).length;
  useRefreshFailure(results.refreshFailed);
  useEffect(() => {
    if (announcement.key === null || queryLength < SEARCH_MIN_LENGTH) return;
    track({name: 'search', params: {query_length: queryLength, result_count: announcement.count, scope: 'movie', has_filters: filtered ? 1 : 0}});
  }, [announcement, queryLength, filtered]);
  return (
    <ResultsGrid
      results={results}
      header={<>{header}<ResultCountRegion announcement={announcement}/></>}
      empty={<EmptyState icon="search" title={searchEmptyTitle(q)} body={SEARCH_COPY.searchEmptyBody}/>}
      watched={watched}
      onOpenTitle={onOpenTitle}
      scrollRef={scrollRef}
    />
  );
}

export interface BrowseResultsViewProps extends SharedProps {
  onClearFilters: () => void;
}

export function BrowseResultsView({filters, filtered, header, watched, onOpenTitle, onClearFilters, scrollRef}: BrowseResultsViewProps) {
  const results = useDiscoverResults(filters);
  const announcement = useAnnouncement(results.settledKey, results.total);
  useRefreshFailure(results.refreshFailed);
  return (
    <ResultsGrid
      results={results}
      header={<>{header}<ResultCountRegion announcement={announcement}/></>}
      empty={(
        <EmptyState
          icon="search"
          title={SEARCH_COPY.browseEmpty}
          primary={filtered ? {label: SEARCH_COPY.clearFilters, onPress: onClearFilters} : undefined}
        />
      )}
      watched={watched}
      onOpenTitle={onOpenTitle}
      scrollRef={scrollRef}
    />
  );
}
