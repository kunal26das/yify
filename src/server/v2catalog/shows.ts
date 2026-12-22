import type {ShowResponse, ShowSeasonResponse, ShowsResponse} from '@/core/domain/catalog';
import {createShowRepository} from '@/server/catalog/sourceRepositories';
import type {Cached} from '@/server/http/lastGood';
import {UpstreamError} from '@/server/http/upstream';
import type {ListShowsResult, Show, ShowEpisode} from '@/server/sources/types/show';
import type {CatalogContext, CatalogResult} from './context';
import {catalogCached, LIST_TTL_MS, SCAN_TTL_MS} from './context';
import {episodeRelease, showDetails, showSummaries} from './project';

export interface ShowScan {
  show: Show | null;
  episodes: ShowEpisode[];
}

export function showDigits(id: number): string {
  return String(id).padStart(7, '0');
}

export function showsPage(page: number, context: CatalogContext): Promise<Cached<ListShowsResult>> {
  return catalogCached(`catalog:shows?page=${page}`, LIST_TTL_MS, 'shows', context, (source) =>
    createShowRepository(source.environment, {signal: source.signal, fetch: source.fetch}).listShows({page}));
}

export async function loadShows(page: number, context: CatalogContext): Promise<CatalogResult<ShowsResponse>> {
  const result = await showsPage(page, context);
  return {
    body: {v: 2, page: result.value.pageNumber, hasMore: result.value.hasMore, results: showSummaries(result.value.shows)},
    source: result.source,
  };
}

export function showScan(id: number, context: CatalogContext): Promise<Cached<ShowScan>> {
  const digits = showDigits(id);
  return catalogCached(`catalog:show:${id}`, SCAN_TTL_MS, 'shows', context, async (source) => {
    const sibling = new AbortController();
    const shows = createShowRepository(source.environment, {signal: AbortSignal.any([source.signal, sibling.signal]), fetch: source.fetch});
    try {
      const [listed, episodes] = await Promise.all([shows.listShows({page: 1, imdbId: digits}), shows.listEpisodes(digits)]);
      const show = listed.shows[0] ?? null;
      if (show === null && episodes.length === 0) throw new UpstreamError('not_found', 200, null);
      return {show, episodes};
    } catch (error) {
      sibling.abort();
      throw error;
    }
  });
}

export async function loadShow(id: number, context: CatalogContext): Promise<CatalogResult<ShowResponse>> {
  const scan = await showScan(id, context);
  return {body: {v: 2, show: showDetails(id, scan.value.show, scan.value.episodes)}, source: scan.source};
}

export async function loadShowSeason(id: number, season: number, context: CatalogContext): Promise<CatalogResult<ShowSeasonResponse>> {
  const scan = await showScan(id, context);
  const episodes = scan.value.episodes.filter((episode) => episode.season === season);
  if (episodes.length === 0) throw new UpstreamError('not_found', 200, null);
  return {body: {v: 2, key: `tv:${id}`, season, episodes: episodes.map(episodeRelease)}, source: scan.source};
}
