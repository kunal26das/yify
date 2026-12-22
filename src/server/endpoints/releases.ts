import {fixturesEnabled} from '@/server/env';
import {fixtureReleases} from '@/server/fixtures/catalog';
import {idParam, notFound, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {isUpstreamError} from '@/server/http/upstream';
import {loadMovieReleases} from '@/server/v2catalog/movies';
import {TITLE_NOT_FOUND} from './title';

export const releasesRoute = withApi('releases', {deadlineMs: 12_000, maxBytes: 16 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  if (params.type !== 'movie') throw notFound('Releases are listed only for movies.');
  const id = idParam(params.id);
  if (fixturesEnabled()) {
    const body = fixtureReleases(id);
    if (body === null) throw notFound(TITLE_NOT_FOUND);
    return {body, policy: 'detail', source: 'fixture'};
  }
  try {
    const loaded = await loadMovieReleases(id, {signal, budget});
    return {body: loaded.body, policy: 'detail', source: loaded.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) throw notFound(TITLE_NOT_FOUND);
    throw error;
  }
});
