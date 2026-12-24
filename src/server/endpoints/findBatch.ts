import type {FindBatchResponse} from '@/core/domain/api';
import {FIND_IDS_PARAM, MAX_FIND_IDS} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {fixtureFind} from '@/server/fixtures/catalog';
import type {CachePolicyName} from '@/server/http/cachePolicy';
import {imdbIdsParam, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {FIND_BATCH_CUTOFF_MS, loadFindBatch} from '@/server/v2catalog/find';

export const FIND_IDS_PER_TOKEN = 10;
export const FIND_ITEM_MAX_BYTES = 8 * KB;

export function findBatchPolicy(body: FindBatchResponse): CachePolicyName {
  if (body.failed.length > 0) return 'lastGood';
  return Object.values(body.items).includes(null) ? 'mappingMiss' : 'mapping';
}

function requestedIds(url: URL): string[] {
  return imdbIdsParam(url.searchParams.get(FIND_IDS_PARAM) ?? undefined);
}

export const findBatchRoute = withApi('find-batch', {
  deadlineMs: FIND_BATCH_CUTOFF_MS + 500,
  maxBytes: MAX_FIND_IDS * FIND_ITEM_MAX_BYTES,
  cost: ({url}) => Math.ceil(requestedIds(url).length / FIND_IDS_PER_TOKEN),
}, async ({url, signal, budget}) => {
  queryParams(url, [FIND_IDS_PARAM]);
  const imdbIds = requestedIds(url);
  if (fixturesEnabled()) {
    const body: FindBatchResponse = {v: 2, items: Object.fromEntries(imdbIds.map((imdbId) => [imdbId, fixtureFind(imdbId)?.artwork ?? null])), failed: []};
    return {body, policy: findBatchPolicy(body), source: 'fixture'};
  }
  const loaded = await loadFindBatch(imdbIds, {signal, budget});
  return {body: loaded.body, policy: findBatchPolicy(loaded.body), source: loaded.source};
});
