import type {SearchResponse} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {fixtureSearch} from '@/server/fixtures/search';
import {pageParam, queryParams, searchQueryParam, searchTypeParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadSearch} from '@/server/tmdb/search';

export const searchRoute = withApi('search', {deadlineMs: 12_000, maxBytes: 60 * KB}, async ({url, signal, budget}) => {
  const query = queryParams(url, ['q', 'type', 'page']);
  const q = searchQueryParam(query.q);
  const type = searchTypeParam(query.type);
  const page = pageParam(query.page);
  if (fixturesEnabled()) return {body: fixtureSearch(q, type, page), policy: 'search', source: 'fixture'};
  const loaded = await loadSearch(q, type, page, signal, budget);
  const body: SearchResponse = {v: 2, q, type, ...loaded.value};
  return {body, policy: 'search', source: loaded.source};
});
