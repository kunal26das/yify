import type {FindResponse} from '@/core/domain/api';
import type {FetchBudget} from '@/server/http/upstream';
import {findTitle} from '@/server/tmdb/find';
import type {CatalogResult} from './context';

export async function loadFind(imdbId: string, signal: AbortSignal, budget?: FetchBudget): Promise<CatalogResult<FindResponse> | null> {
  const found = await findTitle(imdbId, signal, budget);
  return found === null ? null : {body: {v: 2, imdbId, artwork: found.value.artwork}, source: found.source};
}
