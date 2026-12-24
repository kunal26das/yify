import {fixturesEnabled} from '@/server/env';
import {fixtureList} from '@/server/fixtures/catalog';
import {catalogQueryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadCatalogList} from '@/server/v2catalog/movies';

export const catalogListRoute = withApi('list', {deadlineMs: 12_000, maxBytes: 60 * KB}, async ({url, signal, budget}) => {
  const {query} = catalogQueryParams(url);
  if (fixturesEnabled()) return {body: fixtureList(query), policy: 'list', source: 'fixture'};
  const loaded = await loadCatalogList(query, {signal, budget});
  return {body: loaded.body, policy: 'list', source: loaded.source};
});
