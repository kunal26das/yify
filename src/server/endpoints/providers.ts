import {fixturesEnabled} from '@/server/env';
import {fixtureProviders} from '@/server/fixtures/providers';
import {queryParams, regionParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadProviders} from '@/server/tmdb/reference';

export const providersRoute = withApi('providers', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, signal, budget}) => {
  const region = regionParam(queryParams(url, ['region']).region);
  if (fixturesEnabled()) return {body: fixtureProviders(region), policy: 'reference', source: 'fixture'};
  const loaded = await loadProviders(region, signal, budget);
  return {body: {v: 2, region, providers: loaded.value}, policy: 'reference', source: loaded.source};
});
