import {fixturesEnabled} from '@/server/env';
import {fixtureAvailabilityResponse} from '@/server/fixtures/catalog';
import {availabilityRequest, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {AVAILABILITY_CUTOFF_MS, loadAvailability} from '@/server/v2catalog/availability';

export const AVAILABILITY_KEYS_PER_TOKEN = 10;

export const availabilityRoute = withApi('availability', {
  deadlineMs: AVAILABILITY_CUTOFF_MS + 500,
  maxBytes: 200 * KB,
  cost: ({body}) => Math.ceil(availabilityRequest(body).keys.length / AVAILABILITY_KEYS_PER_TOKEN),
}, async ({url, body: input, signal, budget}) => {
  queryParams(url, []);
  const {region, keys} = availabilityRequest(input);
  if (fixturesEnabled()) return {body: fixtureAvailabilityResponse(region, keys), policy: 'availability', source: 'fixture'};
  const loaded = await loadAvailability(region, keys, {signal, budget});
  return {body: loaded.body, policy: loaded.body.failed.length > 0 ? 'lastGood' : 'availability', source: loaded.source};
});
