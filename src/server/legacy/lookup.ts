import type {ResolvedTitle} from '@/core/domain/api';
import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {isUpstreamError, UpstreamError} from '@/server/http/upstream';
import {movieDetails} from '@/server/v2catalog/movies';
import {imdbTitleId, movieTitle} from '@/server/v2catalog/project';

export const LEGACY_OUTAGE_RETRY_SECONDS = 60;

export interface LegacyLookup {
  imdbId: string;
  match: Cached<ResolvedTitle>;
}

export async function legacyMovieLookup(v1Id: number, signal: AbortSignal, budget?: FetchBudget): Promise<LegacyLookup | null> {
  try {
    const details = await movieDetails(v1Id, {signal, budget});
    const title = movieTitle(details.value, []);
    const imdbId = imdbTitleId(details.value.imdbCode);
    if (title === null || imdbId === null) return null;
    const match: ResolvedTitle = {key: title.key, slug: title.slug, title: title.title, year: title.year, posterPath: title.posterPath, imdbId};
    return {imdbId, match: {value: match, source: details.source}};
  } catch (error) {
    if (signal.aborted) throw error;
    if (isUpstreamError(error, 'not_found')) return null;
    if (isUpstreamError(error, 'timeout')) throw error;
    throw new UpstreamError('unavailable', isUpstreamError(error) ? error.status : null, LEGACY_OUTAGE_RETRY_SECONDS);
  }
}
