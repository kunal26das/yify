import {fixturesEnabled} from '@/server/env';
import {fixtureSeason} from '@/server/fixtures/seasons';
import {idParam, notFound, queryParams, seasonParam} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadSeason} from '@/server/tmdb/titles';

export const seasonRoute = withApi('season', {deadlineMs: 12_000, maxBytes: 300 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  if (params.type !== 'tv') throw notFound('Seasons exist only for TV titles.');
  const id = idParam(params.id);
  const number = seasonParam(params.season);
  if (fixturesEnabled()) {
    const season = fixtureSeason(id, number);
    if (season === null) throw notFound('The season was not found.');
    return {body: {v: 2, season}, policy: 'detail', source: 'fixture'};
  }
  const loaded = await loadSeason(id, number, signal, budget);
  if (loaded === null) throw notFound('The season was not found.');
  return {body: {v: 2, season: loaded.value}, policy: 'detail', source: loaded.source};
});
