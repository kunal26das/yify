import type {AvailabilityResponse} from '@/core/domain/api';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import type {CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {runPool, startCutoff} from '@/server/http/pool';
import {hasBudget, isUpstreamError} from '@/server/http/upstream';
import {findTitle} from '@/server/tmdb/find';
import {availabilityFor} from '@/server/tmdb/project';
import {watchProviders} from '@/server/tmdb/requests';
import type {CatalogContext} from './context';
import {titleImdbId} from './keys';

export const AVAILABILITY_CONCURRENCY = 6;
export const AVAILABILITY_CUTOFF_MS = 12_000;

export interface AvailabilityResult {
  body: AvailabilityResponse;
  source: CachedSource;
}

export async function loadAvailability(region: RegionCode, keys: readonly TitleKey[], context: CatalogContext): Promise<AvailabilityResult> {
  const {signal, budget} = context;
  const items: AvailabilityResponse['items'] = {};
  const sources: CachedSource[] = [];
  const done = new Set<TitleKey>();
  const cutoff = startCutoff(AVAILABILITY_CUTOFF_MS);
  const stop = () => cutoff.signal.aborted || signal.aborted || !hasBudget(budget);
  const settle = (key: TitleKey, value: AvailabilityResponse['items'][TitleKey]) => {
    if (cutoff.signal.aborted) return;
    items[key] = value;
    done.add(key);
  };
  try {
    await Promise.race([
      runPool(keys, {limit: AVAILABILITY_CONCURRENCY, stop}, async (key) => {
        try {
          const imdbId = await titleImdbId(key, context);
          const found = await findTitle(imdbId, signal, budget);
          if (found === null) {
            settle(key, null);
            return;
          }
          sources.push(found.source);
          const providers = await watchProviders(found.value.type, found.value.id)(signal, budget);
          sources.push(providers.source);
          settle(key, availabilityFor(providers.value.results, region));
        } catch (error) {
          if (isUpstreamError(error, 'not_found')) settle(key, null);
        }
      }),
      cutoff.reached,
    ]);
  } finally {
    cutoff.cancel();
  }
  const failed = keys.filter((key) => !done.has(key));
  for (const key of failed) delete items[key];
  return {body: {v: 2, region, items, failed}, source: combineSources(sources)};
}
