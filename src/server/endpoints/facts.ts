import type {MovieFactsResponse} from '@/core/domain/api';
import {FACTS_IDS_PARAM, MAX_FACTS_IDS} from '@/core/domain/api';
import type {TitleFacts} from '@/core/domain/insights';
import {titleFacts} from '@/core/domain/insights';
import {fixturesEnabled} from '@/server/env';
import {fixtureMovie} from '@/server/fixtures/catalog';
import type {CachePolicyName} from '@/server/http/cachePolicy';
import {queryParams, titleIdsParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {FACTS_CUTOFF_MS, loadMovieFacts} from '@/server/v2catalog/movies';

export const FACTS_IDS_PER_TOKEN = 10;
export const FACTS_ITEM_MAX_BYTES = 8 * KB;

export function factsPolicy(body: MovieFactsResponse): CachePolicyName {
  return body.failed.length > 0 ? 'lastGood' : 'detail';
}

function requestedIds(url: URL): number[] {
  return titleIdsParam(url.searchParams.get(FACTS_IDS_PARAM) ?? undefined);
}

function fixtureFacts(id: number): TitleFacts | null {
  const movie = fixtureMovie(id);
  return movie === null ? null : titleFacts(movie.title);
}

export const factsRoute = withApi('facts', {
  deadlineMs: FACTS_CUTOFF_MS + 500,
  maxBytes: MAX_FACTS_IDS * FACTS_ITEM_MAX_BYTES,
  cost: ({url}) => Math.ceil(requestedIds(url).length / FACTS_IDS_PER_TOKEN),
}, async ({url, signal, budget}) => {
  queryParams(url, [FACTS_IDS_PARAM]);
  const ids = requestedIds(url);
  if (fixturesEnabled()) {
    const body: MovieFactsResponse = {v: 2, items: Object.fromEntries(ids.map((id) => [String(id), fixtureFacts(id)])), failed: []};
    return {body, policy: factsPolicy(body), source: 'fixture'};
  }
  const loaded = await loadMovieFacts(ids, {signal, budget});
  return {body: loaded.body, policy: factsPolicy(loaded.body), source: loaded.source};
});
