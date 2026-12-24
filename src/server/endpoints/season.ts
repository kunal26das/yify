import {fixturesEnabled} from '@/server/env';
import {fixtureSeason} from '@/server/fixtures/catalog';
import {idParam, notFound, queryParams, seasonParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {isUpstreamError} from '@/server/http/upstream';
import {loadShowSeason} from '@/server/v2catalog/shows';

export const SEASON_NOT_FOUND = 'The season was not found.';

export const seasonRoute = withApi('season', {deadlineMs: 12_000, maxBytes: 300 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  if (params.type !== 'tv') throw notFound('Seasons exist only for TV titles.');
  const id = idParam(params.id);
  const number = seasonParam(params.season);
  if (fixturesEnabled()) {
    const body = fixtureSeason(id, number);
    if (body === null) throw notFound(SEASON_NOT_FOUND);
    return {body, policy: 'detail', source: 'fixture'};
  }
  try {
    const loaded = await loadShowSeason(id, number, {signal, budget});
    return {body: loaded.body, policy: 'detail', source: loaded.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) throw notFound(SEASON_NOT_FOUND);
    throw error;
  }
});
