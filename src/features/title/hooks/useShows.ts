import {useInfiniteQuery} from '@tanstack/react-query';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {ShowSummary} from '@/core/domain/catalog';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {track} from '@/core/platform/telemetry/events';
import {showsQueryOptions} from '@/core/query/options';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {showTitleSummary, useShowArtwork} from '../public/showArtwork';
import {latestEpisodeLabel} from '../public/showLabels';
import {hasMoreShows, seenShowIds, showsPages, skipsEmptyPage, withSeen} from '../showsModel';

export type ShowsStatus = 'loading' | 'ready' | 'empty' | 'unavailable';

export interface ShowsView {
  shows: readonly ShowSummary[];
  status: ShowsStatus;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  loadMore: () => void;
  retry: () => void;
}

export interface ShowCards {
  items: readonly MediaCardItem[];
  subtitleFor: (item: MediaCardItem) => string | null;
  onItemsSeen: (keys: readonly string[]) => void;
}

const NO_KEYS: ReadonlySet<string> = new Set();

export function useShows(): ShowsView {
  const hydrated = useHydrated();
  const {
    data, isError, errorUpdateCount, fetchStatus, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch,
  } = useInfiniteQuery({...showsQueryOptions(), enabled: hydrated});
  const pages = useMemo(() => showsPages(data?.pages), [data]);
  const pageCount = data?.pages.length ?? 0;
  const skipping = skipsEmptyPage(pages, hasNextPage) && !isFetchNextPageError;

  useEffect(() => {
    if (skipping && !isFetchingNextPage) void fetchNextPage();
  }, [skipping, isFetchingNextPage, fetchNextPage, pageCount]);

  const hasMore = hasMoreShows(pages, hasNextPage);
  const empty = pages.shows.length === 0;
  let status: ShowsStatus = 'ready';
  if (data === undefined) status = isError || fetchStatus === 'paused' ? 'unavailable' : 'loading';
  else if (empty) status = skipping || isFetchingNextPage ? 'loading' : isFetchNextPageError ? 'unavailable' : 'empty';

  const shownCount = pages.shows.length;
  const impressed = useRef(false);
  useEffect(() => {
    if (impressed.current || shownCount === 0) return;
    impressed.current = true;
    track({name: 'shows_impression', params: {show_count: shownCount}});
  }, [shownCount]);

  useEffect(() => {
    if (status === 'unavailable') track({name: 'shows_unavailable', params: {}});
  }, [status, errorUpdateCount]);

  return {
    shows: pages.shows,
    status,
    hasMore,
    loadingMore: isFetchingNextPage,
    loadMoreFailed: isFetchNextPageError && !empty,
    loadMore: () => {
      if (hasMore && !isFetchingNextPage) void fetchNextPage();
    },
    retry: () => {
      if (isFetchNextPageError) void fetchNextPage();
      else void refetch();
    },
  };
}

export function useShowCards(shows: readonly ShowSummary[]): ShowCards {
  const [seen, setSeen] = useState(NO_KEYS);
  const imdbIds = useMemo(() => seenShowIds(shows, seen), [shows, seen]);
  const artwork = useShowArtwork(imdbIds);
  const items = useMemo<MediaCardItem[]>(
    () => shows.map((show) => ({kind: 'title', title: showTitleSummary(show, artwork.get(show.imdbId) ?? null)})),
    [shows, artwork],
  );
  const labels = useMemo(() => new Map(shows.map((show) => [show.key, latestEpisodeLabel(show)])), [shows]);
  const subtitleFor = useCallback((item: MediaCardItem) => labels.get(item.kind === 'title' ? item.title.key : item.key) ?? null, [labels]);
  const onItemsSeen = useCallback((keys: readonly string[]) => setSeen((current) => withSeen(current, keys)), []);
  return {items, subtitleFor, onItemsSeen};
}
