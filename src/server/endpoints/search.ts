import {fixturesEnabled} from '@/server/env';
import {fixtureSearch} from '@/server/fixtures/catalog';
import {catalogQueryParams, searchQueryParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadCatalogSearch} from '@/server/v2catalog/movies';

export const searchRoute = withApi('search', {deadlineMs: 12_000, maxBytes: 60 * KB}, async ({url, signal, budget}) => {
  const {query, params} = catalogQueryParams(url, ['q']);
  const q = searchQueryParam(params.q);
  if (fixturesEnabled()) return {body: fixtureSearch(q, query), policy: 'search', source: 'fixture'};
  const loaded = await loadCatalogSearch(q, query, {signal, budget});
  return {body: loaded.body, policy: 'search', source: loaded.source};
});
