import {fixturesEnabled} from '@/server/env';
import {fixtureHome} from '@/server/fixtures/catalog';
import {queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {UpstreamError} from '@/server/http/upstream';
import {HOME_ASSEMBLY_MS, loadCatalogHome} from '@/server/v2catalog/home';

export const homeRoute = withApi('home', {deadlineMs: HOME_ASSEMBLY_MS + 500, maxBytes: 150 * KB}, async ({url, signal, budget}) => {
  queryParams(url, []);
  if (fixturesEnabled()) return {body: fixtureHome(), policy: 'list', source: 'fixture'};
  const home = await loadCatalogHome({signal, budget});
  if (home.body.hero.length === 0 && home.body.rails.length === 0) throw new UpstreamError(home.pending ? 'timeout' : 'unavailable', null, null);
  return {body: home.body, policy: home.pending ? 'lastGood' : 'list', source: home.source};
});
