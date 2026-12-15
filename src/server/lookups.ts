import type {FindResponse, LegacyMovieResponse} from '@/core/domain/api';
import {fixturesEnabled, legacyCatalogMode} from '@/server/env';
import {fixtureFind, fixtureLegacyMovie} from '@/server/fixtures/mappings';
import type {ResponseSource} from '@/server/http/respond';
import type {FetchBudget} from '@/server/http/upstream';
import {legacyMovieLookup} from '@/server/legacy/lookup';
import {findMatch} from '@/server/tmdb/find';
import {titlePath} from '@/server/tmdb/project';

export interface Lookup<T> {
  body: T;
  source: ResponseSource;
}

export async function findLookup(imdbId: string, signal: AbortSignal, budget?: FetchBudget): Promise<Lookup<FindResponse> | null> {
  if (fixturesEnabled()) {
    const fixture = fixtureFind(imdbId);
    return fixture === null ? null : {body: fixture, source: 'fixture'};
  }
  const match = await findMatch(imdbId, signal, budget);
  return match === null ? null : {body: {v: 2, imdbId, match: match.value}, source: match.source};
}

export async function legacyMovieResponse(v1Id: number, signal: AbortSignal, budget?: FetchBudget): Promise<Lookup<LegacyMovieResponse> | null> {
  if (legacyCatalogMode() === 'gone') return null;
  if (fixturesEnabled()) {
    const fixture = fixtureLegacyMovie(v1Id);
    return fixture === null ? null : {body: fixture, source: 'fixture'};
  }
  const found = await legacyMovieLookup(v1Id, signal, budget);
  if (found === null) return null;
  const match = found.match.value;
  return {body: {v: 2, v1Id, imdbId: found.imdbId, match, path: titlePath(match.key, match.slug)}, source: found.match.source};
}
