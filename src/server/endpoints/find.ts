import {imdbIdParam, notFound, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {findLookup} from '@/server/lookups';

export const findRoute = withApi('find', {deadlineMs: 12_000, maxBytes: 4 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const found = await findLookup(imdbIdParam(params.imdbId), signal, budget);
  if (found === null) throw notFound('No title has this IMDb id.');
  return {body: found.body, policy: 'mapping', source: found.source};
});
