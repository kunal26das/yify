import type {FindResponse} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {fixtureFind} from '@/server/fixtures/mappings';
import type {ResponseSource} from '@/server/http/respond';
import type {FetchBudget} from '@/server/http/upstream';
import {findMatch} from '@/server/tmdb/find';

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
