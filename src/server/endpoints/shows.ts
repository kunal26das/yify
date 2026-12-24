import {fixturesEnabled} from '@/server/env';
import {fixtureShows} from '@/server/fixtures/catalog';
import {pageParam, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadShows} from '@/server/v2catalog/shows';

export const showsRoute = withApi('shows', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, signal, budget}) => {
  const page = pageParam(queryParams(url, ['page']).page);
  if (fixturesEnabled()) return {body: fixtureShows(page), policy: 'list', source: 'fixture'};
  const loaded = await loadShows(page, {signal, budget});
  return {body: loaded.body, policy: 'list', source: loaded.source};
});
