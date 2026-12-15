import {fixturesEnabled} from '@/server/env';
import {fixtureRegions} from '@/server/fixtures/regions';
import {queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadRegions} from '@/server/tmdb/reference';

export const regionsRoute = withApi('regions', {deadlineMs: 12_000, maxBytes: 20 * KB}, async ({url, signal, budget}) => {
  queryParams(url, []);
  if (fixturesEnabled()) return {body: fixtureRegions(), policy: 'reference', source: 'fixture'};
  const loaded = await loadRegions(signal, budget);
  return {body: {v: 2, regions: loaded.value}, policy: 'reference', source: loaded.source};
});
