import {fixturesEnabled} from '@/server/env';
import {idParam, notFound, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {getPerson, loadPerson} from '@/server/tmdb/titles';

export const personRoute = withApi('person', {deadlineMs: 12_000, maxBytes: 200 * KB}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const id = idParam(params.id);
  if (fixturesEnabled()) {
    const person = await getPerson(id, signal);
    if (person === null) throw notFound('The person was not found.');
    return {body: {v: 2, person}, policy: 'person', source: 'fixture'};
  }
  const loaded = await loadPerson(id, signal, budget);
  if (loaded === null) throw notFound('The person was not found.');
  return {body: {v: 2, person: loaded.value}, policy: 'person', source: loaded.source};
});
