import {fixturesEnabled} from '@/server/env';
import {fixtureMovie, fixtureShow} from '@/server/fixtures/catalog';
import {idParam, mediaTypeParam, notFound, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {isUpstreamError} from '@/server/http/upstream';
import {loadMovieTitle} from '@/server/v2catalog/movies';
import {loadShow} from '@/server/v2catalog/shows';

export const TITLE_NOT_FOUND = 'The title was not found.';

export const titleRoute = withApi('title', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const type = mediaTypeParam(params.type);
  const id = idParam(params.id);
  if (fixturesEnabled()) {
    const body = type === 'movie' ? fixtureMovie(id) : fixtureShow(id);
    if (body === null) throw notFound(TITLE_NOT_FOUND);
    return {body, policy: 'detail', source: 'fixture'};
  }
  try {
    const loaded = type === 'movie' ? await loadMovieTitle(id, {signal, budget}) : await loadShow(id, {signal, budget});
    return {body: loaded.body, policy: 'detail', source: loaded.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) throw notFound(TITLE_NOT_FOUND);
    throw error;
  }
});
