import type {ShowResponse} from '@/core/domain/catalog';
import {FRESH_SHOW_PARAM} from '@/core/domain/catalog';
import {fixturesEnabled} from '@/server/env';
import {fixtureMovie, fixtureShow} from '@/server/fixtures/catalog';
import {idParam, invalidRequest, mediaTypeParam, notFound, queryParams} from '@/server/http/params';
import type {CachePolicyName} from '@/server/http/cachePolicy';
import {KB, withApi} from '@/server/http/respond';
import {isUpstreamError} from '@/server/http/upstream';
import {loadMovieTitle} from '@/server/v2catalog/movies';
import {loadShow} from '@/server/v2catalog/shows';

export const TITLE_NOT_FOUND = 'The title was not found.';

function freshParam(value: string | undefined): boolean {
  if (value === undefined) return false;
  if (value !== '1') throw invalidRequest(`${FRESH_SHOW_PARAM} must be 1.`);
  return true;
}

function showPolicy(body: ShowResponse, fresh: boolean): CachePolicyName {
  if (body.show.releaseStatus !== 'unavailable') return 'detail';
  return fresh ? 'private' : 'lastGood';
}

export const titleRoute = withApi('title', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, params, signal, budget}) => {
  const type = mediaTypeParam(params.type);
  const fresh = freshParam(queryParams(url, type === 'tv' ? [FRESH_SHOW_PARAM] : [])[FRESH_SHOW_PARAM]);
  const id = idParam(params.id);
  if (fixturesEnabled()) {
    const movie = type === 'movie' ? fixtureMovie(id) : null;
    if (movie !== null) return {body: movie, policy: 'detail', source: 'fixture'};
    const show = type === 'tv' ? fixtureShow(id) : null;
    if (show === null) throw notFound(TITLE_NOT_FOUND);
    return {body: show, policy: showPolicy(show, fresh), source: 'fixture'};
  }
  try {
    if (type === 'movie') {
      const movie = await loadMovieTitle(id, {signal, budget});
      return {body: movie.body, policy: 'detail', source: movie.source};
    }
    const show = await loadShow(id, {signal, budget});
    return {body: show.body, policy: showPolicy(show.body, fresh), source: show.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) throw notFound(TITLE_NOT_FOUND);
    throw error;
  }
});
