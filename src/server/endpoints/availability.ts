import type {AvailabilityResponse} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {emptyAvailability, fixtureAvailability, knownAvailabilityKey} from '@/server/fixtures/availability';
import {availabilityRequest, queryParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {AVAILABILITY_CUTOFF_MS, loadAvailability} from '@/server/tmdb/availability';

export const AVAILABILITY_KEYS_PER_TOKEN = 10;

export const availabilityRoute = withApi('availability', {
  deadlineMs: AVAILABILITY_CUTOFF_MS + 500,
  maxBytes: 200 * KB,
  cost: ({body}) => Math.ceil(availabilityRequest(body).keys.length / AVAILABILITY_KEYS_PER_TOKEN),
}, async ({url, body: input, signal, budget}) => {
  queryParams(url, []);
  const {region, keys} = availabilityRequest(input);
  if (fixturesEnabled()) {
    const items: AvailabilityResponse['items'] = {};
    for (const key of keys) {
      items[key] = fixtureAvailability(region, key) ?? (knownAvailabilityKey(key) ? emptyAvailability(region) : null);
    }
    const body: AvailabilityResponse = {v: 2, region, items, failed: []};
    return {body, policy: 'availability', source: 'fixture'};
  }
  const loaded = await loadAvailability(region, keys, signal, budget);
  return {body: loaded.body, policy: loaded.body.failed.length > 0 ? 'lastGood' : 'availability', source: loaded.source};
});
