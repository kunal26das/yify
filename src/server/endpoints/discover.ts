import type {DiscoverResponse} from '@/core/domain/api';
import {fixturesEnabled} from '@/server/env';
import {fixtureDiscover} from '@/server/fixtures/discover';
import {discoverParams} from '@/server/http/params';
import {KB, withApi} from '@/server/http/respond';
import {loadDiscover} from '@/server/tmdb/titles';

export const discoverRoute = withApi('discover', {deadlineMs: 12_000, maxBytes: 60 * KB}, async ({url, signal, budget}) => {
  const {params, page} = discoverParams(url);
  if (fixturesEnabled()) return {body: fixtureDiscover(params.type), policy: 'list', source: 'fixture'};
  const loaded = await loadDiscover(params, page, signal, budget);
  const body: DiscoverResponse = {v: 2, ...loaded.value};
  return {body, policy: 'list', source: loaded.source};
});
