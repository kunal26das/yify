import {fixturesEnabled} from '@/server/env';
import {fixtureFind} from '@/server/fixtures/catalog';
import {imdbIdParam, notFound, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadFind} from '@/server/v2catalog/find';

export const findRoute = withApi('find', {deadlineMs: 12_000, maxBytes: 8 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const imdbId = imdbIdParam(params.imdbId);
  if (fixturesEnabled()) {
    const body = fixtureFind(imdbId);
    if (body === null) throw notFound('No title has this IMDb id.');
    return {body, policy: 'mapping', source: 'fixture'};
  }
  const found = await loadFind(imdbId, signal, budget);
  if (found === null) throw notFound('No title has this IMDb id.');
  return {body: found.body, policy: 'mapping', source: found.source};
});
