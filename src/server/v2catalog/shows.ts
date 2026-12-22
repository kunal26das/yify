import type {ShowResponse, ShowSeasonResponse, ShowsResponse} from '@/core/domain/catalog';
import {createShowRepository} from '@/server/catalog/sourceRepositories';
import {timer} from '@/server/http/clock';
import type {Cached} from '@/server/http/lastGood';
import type {UpstreamFailure} from '@/server/http/upstream';
import {UpstreamError} from '@/server/http/upstream';
import type {ListShowsResult, Show, ShowEpisode} from '@/server/sources/types/show';
import type {CatalogContext, CatalogResult} from './context';
import {catalogCached, catalogFailure, LIST_TTL_MS, SCAN_TTL_MS} from './context';
import {episodeRelease, showDetails, showSummaries} from './project';

export const SCAN_DEADLINE_MS = 10_000;

export interface ShowScan {
  show: Show | null;
  episodes: ShowEpisode[];
}

export class EpisodePagesError extends UpstreamError {
  readonly show: Show | null;

  constructor(failure: UpstreamFailure, show: Show | null) {
    super(failure, null, null);
    this.name = 'EpisodePagesError';
    this.show = show;
  }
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

function scanFailure(error: unknown, expired: boolean): UpstreamFailure {
  if (expired) return 'timeout';
  const mapped = catalogFailure(error);
  return mapped instanceof UpstreamError ? mapped.failure : 'unavailable';
}

export function showScan(id: number, context: CatalogContext): Promise<Cached<ShowScan>> {
  const digits = showDigits(id);
  return catalogCached(`catalog:show:${id}`, SCAN_TTL_MS, 'shows', context, async (source) => {
    const deadline = timer(SCAN_DEADLINE_MS);
    const shows = createShowRepository(source.environment, {signal: AbortSignal.any([source.signal, deadline.signal]), fetch: source.fetch});
    try {
      let listed: ListShowsResult;
      try {
        listed = await shows.listShows({page: 1, imdbId: digits});
      } catch (error) {
        if (source.signal.aborted) throw error;
        throw new UpstreamError(scanFailure(error, deadline.signal.aborted), null, null);
      }
      const show = listed.shows[0] ?? null;
      let episodes: ShowEpisode[];
      try {
        episodes = await shows.listEpisodes(digits);
      } catch (error) {
        if (source.signal.aborted) throw error;
        throw new EpisodePagesError(scanFailure(error, deadline.signal.aborted), show);
      }
      if (show === null && episodes.length === 0) throw new UpstreamError('not_found', 200, null);
      return {show, episodes};
    } finally {
      deadline.cancel();
    }
  }, 'request');
}

export async function loadShow(id: number, context: CatalogContext): Promise<CatalogResult<ShowResponse>> {
  try {
    const scan = await showScan(id, context);
    return {body: {v: 2, show: showDetails(id, scan.value.show, scan.value.episodes)}, source: scan.source};
  } catch (error) {
    if (!(error instanceof EpisodePagesError)) throw error;
    return {body: {v: 2, show: showDetails(id, error.show, null)}, source: 'upstream'};
  }
}

export async function loadShowSeason(id: number, season: number, context: CatalogContext): Promise<CatalogResult<ShowSeasonResponse>> {
  const scan = await showScan(id, context);
  const episodes = scan.value.episodes.filter((episode) => episode.season === season);
  if (episodes.length === 0) throw new UpstreamError('not_found', 200, null);
  return {body: {v: 2, key: `tv:${id}`, season, episodes: episodes.map(episodeRelease)}, source: scan.source};
}
