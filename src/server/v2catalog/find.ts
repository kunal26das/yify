import type {FindBatchResponse, FindResponse} from '@/core/domain/api';
import type {CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {runPool, startCutoff} from '@/server/http/pool';
import type {FetchBudget} from '@/server/http/upstream';
import {findTitle} from '@/server/tmdb/find';
import type {CatalogContext, CatalogResult} from './context';

export const FIND_BATCH_CONCURRENCY = 6;
export const FIND_BATCH_CUTOFF_MS = 10_000;

export async function loadFind(imdbId: string, signal: AbortSignal, budget?: FetchBudget): Promise<CatalogResult<FindResponse> | null> {
  const found = await findTitle(imdbId, signal, budget);
  return found === null ? null : {body: {v: 2, imdbId, artwork: found.value.artwork}, source: found.source};
}

export async function loadFindBatch(imdbIds: readonly string[], context: CatalogContext): Promise<CatalogResult<FindBatchResponse>> {
  const {signal, budget} = context;
  const items: FindBatchResponse['items'] = {};
  const sources: CachedSource[] = [];
  const cutoff = startCutoff(FIND_BATCH_CUTOFF_MS);
  try {
    await Promise.race([
      runPool(imdbIds, {limit: FIND_BATCH_CONCURRENCY, stop: () => cutoff.signal.aborted || signal.aborted}, async (imdbId) => {
        const found = await findTitle(imdbId, signal, budget);
        if (cutoff.signal.aborted) return;
        if (found !== null) sources.push(found.source);
        items[imdbId] = found === null ? null : found.value.artwork;
      }),
      cutoff.reached,
    ]);
  } finally {
    cutoff.cancel();
  }
  const settled = {...items};
  const failed = imdbIds.filter((imdbId) => !Object.hasOwn(settled, imdbId));
  return {body: {v: 2, items: settled, failed}, source: combineSources(sources)};
}
