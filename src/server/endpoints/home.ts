import {fixturesEnabled} from '@/server/env';
import {fixtureHome} from '@/server/fixtures/home';
import {queryParams, regionParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {HOME_ASSEMBLY_MS, loadHome} from '@/server/tmdb/home';

export const homeRoute = withApi('home', {deadlineMs: HOME_ASSEMBLY_MS + 500, maxBytes: 150 * KB}, async ({url, signal, budget}) => {
  const region = regionParam(queryParams(url, ['region']).region);
  if (fixturesEnabled()) return {body: fixtureHome(region), policy: 'list', source: 'fixture'};
  const home = await loadHome(region, signal, budget);
  return {body: home.body, policy: home.degraded ? 'lastGood' : 'list', source: home.source};
});
