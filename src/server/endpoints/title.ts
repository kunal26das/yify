import {fixturesEnabled} from '@/server/env';
import {idParam, mediaTypeParam, notFound, optionalRegionParam, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {getMovie, getTv, loadTitle} from '@/server/tmdb/titles';

export const titleRoute = withApi('title', {deadlineMs: 12_000, maxBytes: 80 * KB}, async ({url, params, signal, budget}) => {
  const type = mediaTypeParam(params.type);
  const id = idParam(params.id);
  const region = optionalRegionParam(queryParams(url, ['region']).region);
  if (fixturesEnabled()) {
    const title = type === 'movie' ? await getMovie(id, region, signal) : await getTv(id, region, signal);
    if (title === null) throw notFound('The title was not found.');
    return {body: {v: 2, title}, policy: 'detail', source: 'fixture'};
  }
  const loaded = await loadTitle(type, id, region, signal, budget);
  if (loaded === null) throw notFound('The title was not found.');
  return {body: {v: 2, title: loaded.value}, policy: loaded.partial ? 'lastGood' : 'detail', source: loaded.source};
});
