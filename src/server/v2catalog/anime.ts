import type {AnimeRelease, AnimeResponse} from '@/core/domain/catalog';
import {projectAnimeList} from '@/server/catalog/projections';
import type {FetchBudget} from '@/server/http/upstream';
import {recordUpstream, spend, UpstreamError} from '@/server/http/upstream';
import type {NyaaTransport} from '@/server/sources/nyaa/nyaa';
import {NyaaAnimeRepository, NyaaFeedError} from '@/server/sources/nyaa/nyaa';
import type {ListAnimeParams, ListAnimeResult} from '@/server/sources/types/anime';

const RELEASE_ID_PREFIX = 'nyaa:';

export interface AnimeContext {
  signal: AbortSignal;
  budget?: FetchBudget;
  fetch?: typeof fetch;
  transport?: NyaaTransport;
}

export function animeReleases(result: ListAnimeResult): AnimeRelease[] {
  return projectAnimeList(result).releases.map((release) => ({...release, id: Number(release.id.slice(RELEASE_ID_PREFIX.length))}));
}

export function animeFailure(error: unknown): unknown {
  if (error instanceof UpstreamError) return error;
  if (error instanceof Error && error.name === 'AbortError') return error;
  if (error instanceof NyaaFeedError && error.code === 'rate_limited') {
    return new UpstreamError('rate_limited', error.upstreamStatus ?? 429, error.retryAfterSeconds ?? 60, true);
  }
  return new UpstreamError('unavailable', error instanceof NyaaFeedError ? error.upstreamStatus ?? null : null, null);
}

export async function loadAnime(params: ListAnimeParams, context: AnimeContext): Promise<{body: AnimeResponse}> {
  try {
    const repository = new NyaaAnimeRepository({
      signal: context.signal, fetch: context.fetch, transport: context.transport, admit: () => spend(context.budget),
      observe: ({status, ms}) => recordUpstream(context.budget, {host: 'anime', status, ms}),
    });
    return {body: {v: 2, releases: animeReleases(await repository.listAnime(params))}};
  } catch (error) {
    throw animeFailure(error);
  }
}
