import {fixturesEnabled} from '@/server/env';
import {fixtureGenres} from '@/server/fixtures/genres';
import {queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadGenres} from '@/server/tmdb/reference';

export const genresRoute = withApi('genres', {deadlineMs: 12_000, maxBytes: 8 * KB}, async ({url, signal, budget}) => {
  queryParams(url, []);
  if (fixturesEnabled()) return {body: fixtureGenres(), policy: 'reference', source: 'fixture'};
  const loaded = await loadGenres(signal, budget);
  return {body: {v: 2, genres: loaded.value}, policy: 'reference', source: loaded.source};
});
