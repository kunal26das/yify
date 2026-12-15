import type {LegacyMovieResponse} from '@/core/domain/api';
import {fixturesEnabled, legacyCatalogMode} from '@/server/env';
import {fixtureLegacyMovie} from '@/server/fixtures/mappings';
import type {FetchBudget} from '@/server/http/upstream';
import type {Lookup} from '@/server/lookups';
import {titlePath} from '@/server/tmdb/project';
import {legacyMovieLookup} from './lookup';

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
