import type {ShowResponse} from '@/core/domain/catalog';
import {fixturesEnabled} from '@/server/env';
import {fixtureMovie, fixtureShow} from '@/server/fixtures/catalog';
import {idParam, mediaTypeParam, notFound, queryParams} from '@/server/http/params';
import type {CachePolicyName} from '@/server/http/cachePolicy';
import {KB, withApi} from '@/server/http/respond';
import {isUpstreamError} from '@/server/http/upstream';
import {loadMovieTitle} from '@/server/v2catalog/movies';
import {loadShow} from '@/server/v2catalog/shows';

export const TITLE_NOT_FOUND = 'The title was not found.';

function showPolicy(body: ShowResponse): CachePolicyName {
  return body.show.releaseStatus === 'unavailable' ? 'lastGood' : 'detail';
}

export const titleRoute = withApi('title', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const type = mediaTypeParam(params.type);
  const id = idParam(params.id);
  if (fixturesEnabled()) {
    const movie = type === 'movie' ? fixtureMovie(id) : null;
    if (movie !== null) return {body: movie, policy: 'detail', source: 'fixture'};
    const show = type === 'tv' ? fixtureShow(id) : null;
    if (show === null) throw notFound(TITLE_NOT_FOUND);
    return {body: show, policy: showPolicy(show), source: 'fixture'};
  }
  try {
    if (type === 'movie') {
      const movie = await loadMovieTitle(id, {signal, budget});
      return {body: movie.body, policy: 'detail', source: movie.source};
    }
    const show = await loadShow(id, {signal, budget});
    return {body: show.body, policy: showPolicy(show.body), source: show.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) throw notFound(TITLE_NOT_FOUND);
    throw error;
  }
});
