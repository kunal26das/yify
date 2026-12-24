import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import {cached} from '@/server/http/lastGood';
import {FETCH_BUDGET, UpstreamError} from '@/server/http/upstream';
import type {CatalogContext} from './context';
import {MAPPING_TTL_MS} from './context';
import {movieDetails, movieImdbKey} from './movies';
import {imdbTitleId, showImdbId} from './project';

export const KEY_MAPPING_FETCHES = {movie: 1, tv: 0} as const;
export const FIND_FETCHES = 1;
export const PROVIDER_FETCHES = 1;
export const AVAILABILITY_KEY_FETCHES = {
  movie: KEY_MAPPING_FETCHES.movie + FIND_FETCHES + PROVIDER_FETCHES,
  tv: KEY_MAPPING_FETCHES.tv + FIND_FETCHES + PROVIDER_FETCHES,
} as const;
export const MAPPED_KEY_FETCHES = PROVIDER_FETCHES;

export function coldKeysPerInvocation(type: keyof typeof AVAILABILITY_KEY_FETCHES, budget: number = FETCH_BUDGET): number {
  return Math.floor(budget / AVAILABILITY_KEY_FETCHES[type]);
}

export async function movieImdbId(id: number, context: CatalogContext): Promise<string> {
  const mapped = await cached(movieImdbKey(id), MAPPING_TTL_MS, async (loadSignal) => {
    const details = await movieDetails(id, {...context, signal: loadSignal});
    const imdbId = imdbTitleId(details.value.imdbCode);
    if (imdbId === null) throw new UpstreamError('not_found', 200, null);
    return {value: imdbId, bytes: imdbId.length};
  }, context.signal);
  return mapped.value;
}

export async function titleImdbId(key: TitleKey, context: CatalogContext): Promise<string> {
  const parsed = parseTitleKey(key);
  if (parsed === null) throw new UpstreamError('not_found', null, null);
  return parsed.type === 'tv' ? showImdbId(parsed.id) : movieImdbId(parsed.id, context);
}
