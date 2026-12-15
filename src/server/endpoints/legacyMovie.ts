import {notFound, queryParams, v1IdParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {legacyMovieResponse} from '@/server/legacy/movieResponse';

export const legacyMovieRoute = withApi('legacy-movie', {deadlineMs: 12_000, maxBytes: 4 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const found = await legacyMovieResponse(v1IdParam(params.v1Id), signal, budget);
  if (found === null) throw notFound('This old movie id is unknown.');
  return {body: found.body, policy: 'mapping', source: found.source};
});
