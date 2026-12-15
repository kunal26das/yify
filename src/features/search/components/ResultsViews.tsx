import type {ReactNode, Ref} from 'react';
import {useEffect, useMemo} from 'react';
import type {FlatList} from 'react-native';
import {View} from 'react-native';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {PersonSummary} from '@/core/domain/person';
import type {DiscoverParams, SearchResult, SearchType, SearchUrlState} from '@/core/domain/search';
import type {TitleSummary} from '@/core/domain/title';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {track} from '@/core/platform/telemetry/events';
import {SEARCH_MIN_LENGTH} from '@/core/query/options';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {PosterGrid} from '@/core/ui/components/PosterGrid';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {peopleEmptyTitle, SEARCH_COPY, searchEmptyTitle} from '../copy';
import {useAnnouncement} from '../hooks/useAnnouncement';
import {useDiscoverResults} from '../hooks/useDiscoverResults';
import {useSearchResults} from '../hooks/useSearchResults';
import {ResultCountRegion} from '../platform/ResultCountRegion';
import type {ResultsState} from '../results';
import {activeFilterCount} from '../searchState';
import {ResultRows} from './ResultRows';
import {StatusFallback} from './ResultStates';

interface SharedProps {
  chips: ReactNode;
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

function titleItems(titles: readonly TitleSummary[]): MediaCardItem[] {
  return titles.map((title) => ({kind: 'title', title}));
}

function searchTitles(results: readonly SearchResult[]): MediaCardItem[] {
  return results.flatMap((result) => (result.kind === 'title' ? [{kind: 'title' as const, title: result.title}] : []));
}

export interface SearchResultsViewProps extends SharedProps {
  q: string;
  type: SearchType;
  onOpenPerson: (person: PersonSummary, href: string) => void;
  rowsRef: Ref<FlatList<SearchResult>>;
}

export function SearchResultsView({q, type, chips, watched, onOpenTitle, onOpenPerson, scrollRef, rowsRef}: SearchResultsViewProps) {
  const results = useSearchResults(q, type);
  const announcement = useAnnouncement(results.settledKey, results.total);
  const queryLength = normalizeSearchQuery(q).length;
  useRefreshFailure(results.refreshFailed);
  useEffect(() => {
    if (announcement.key === null || queryLength < SEARCH_MIN_LENGTH) return;
    track({name: 'search', params: {query_length: queryLength, result_count: announcement.count, scope: type, has_filters: type === 'all' ? 0 : 1}});
  }, [announcement, queryLength, type]);
  const gridItems = useMemo(() => searchTitles(results.items), [results.items]);
  const header = (
    <>
      {chips}
      <ResultCountRegion announcement={announcement}/>
    </>
  );
  const emptyTitle = type === 'person' ? peopleEmptyTitle(q) : searchEmptyTitle(q);
  const empty = (
    <StatusFallback
      status={results.status}
      onRetry={results.retry}
      empty={<EmptyState icon="search" title={emptyTitle} body={type === 'person' ? undefined : SEARCH_COPY.searchEmptyBody}/>}
    />
  );
  if (type === 'movie' || type === 'tv') {
    return (
      <View dataSet={{searchResults: ''}} style={{flex: 1}}>
        <PosterGrid
          items={gridItems}
          surface="search"
          status={gridStatus(results)}
          hasMore={results.hasMore}
          loadingMore={results.loadingMore}
          onLoadMore={results.loadMore}
          onRetry={results.retry}
          onOpen={onOpenTitle}
          header={header}
          empty={empty}
          watchedKeys={watched}
          scrollRef={scrollRef}
        />
      </View>
    );
  }
  return (
    <ResultRows
      results={results}
      header={header}
      empty={empty}
      watched={watched}
      onOpenTitle={onOpenTitle}
      onOpenPerson={onOpenPerson}
      scrollRef={rowsRef}
    />
  );
}

export interface BrowseResultsViewProps extends SharedProps {
  state: SearchUrlState;
  params: DiscoverParams;
  onClearFilters: () => void;
}

export function BrowseResultsView({state, params, chips, watched, onOpenTitle, onClearFilters, scrollRef}: BrowseResultsViewProps) {
  const results = useDiscoverResults(params);
  const announcement = useAnnouncement(results.settledKey, results.total);
  useRefreshFailure(results.refreshFailed);
  const items = useMemo(() => titleItems(results.items), [results.items]);
  const filtered = activeFilterCount(state) > 0;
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
        header={(
          <>
            {chips}
            <ResultCountRegion announcement={announcement}/>
          </>
        )}
        empty={(
          <StatusFallback
            status={results.status}
            onRetry={results.retry}
            empty={(
              <EmptyState
                icon="search"
                title={SEARCH_COPY.browseEmpty}
                primary={filtered ? {label: SEARCH_COPY.clearFilters, onPress: onClearFilters} : undefined}
              />
            )}
          />
        )}
        watchedKeys={watched}
        scrollRef={scrollRef}
      />
    </View>
  );
}
