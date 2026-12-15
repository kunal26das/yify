import type {ResolvedTitle} from '@/core/domain/api';
import {legacyCatalogMode} from '@/server/env';
import type {Cached} from '@/server/http/lastGood';
import {cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {isUpstreamError, UpstreamError} from '@/server/http/upstream';
import {findMatch} from '@/server/tmdb/find';
import {LEGACY_TTL, legacyFetch} from './yts/client';
import {YtsRejectedError, ytsRecord} from './yts/dto';

export const LEGACY_OUTAGE_RETRY_SECONDS = 60;

const IMDB_TITLE = /^tt\d{7,10}$/;

export interface LegacyLookup {
  imdbId: string;
  match: Cached<ResolvedTitle>;
}

export async function legacyImdbId(v1Id: number, signal: AbortSignal, budget?: FetchBudget): Promise<string | null> {
  try {
    const found = await cached(`legacy-imdb:${v1Id}`, LEGACY_TTL.lookup, async (loadSignal) => {
      const {envelope} = await legacyFetch('movie_details.json', {movie_id: String(v1Id)}, loadSignal, budget);
      const movie = envelope.data.movie;
      const code = ytsRecord(movie) ? movie.imdb_code : null;
      if (typeof code !== 'string' || !IMDB_TITLE.test(code)) throw new UpstreamError('not_found', 200, null);
      return {value: code, bytes: code.length};
    }, signal);
    return found.value;
  } catch (error) {
    if (signal.aborted) throw error;
    if (isUpstreamError(error, 'not_found') || error instanceof YtsRejectedError) return null;
    if (isUpstreamError(error, 'timeout')) throw error;
    throw new UpstreamError('unavailable', isUpstreamError(error) ? error.status : null, LEGACY_OUTAGE_RETRY_SECONDS);
  }
}

export async function legacyMovieLookup(v1Id: number, signal: AbortSignal, budget?: FetchBudget): Promise<LegacyLookup | null> {
  if (legacyCatalogMode() === 'gone') return null;
  const imdbId = await legacyImdbId(v1Id, signal, budget);
  if (imdbId === null) return null;
  const match = await findMatch(imdbId, signal, budget);
  return match === null ? null : {imdbId, match};
}
