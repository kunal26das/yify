import type {LegacyMovieResponse} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {fixtureLegacyMovie} from '@/server/fixtures/catalog';
import type {ResponseSource} from '@/server/http/respond';
import type {FetchBudget} from '@/server/http/upstream';
import {titlePath} from '@/server/v2catalog/paths';
import {legacyMovieLookup} from './lookup';

export interface Lookup<T> {
  body: T;
  source: ResponseSource;
}

export async function legacyMovieResponse(v1Id: number, signal: AbortSignal, budget?: FetchBudget): Promise<Lookup<LegacyMovieResponse> | null> {
  if (fixturesEnabled()) {
    const fixture = fixtureLegacyMovie(v1Id);
    return fixture === null ? null : {body: fixture, source: 'fixture'};
  }
  const found = await legacyMovieLookup(v1Id, signal, budget);
  if (found === null) return null;
  const match = found.match.value;
  return {body: {v: 2, v1Id, imdbId: found.imdbId, match, path: titlePath(match.key, match.slug)}, source: found.match.source};
}
