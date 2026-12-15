import type {AvailabilityResponse} from '@/core/domain/api';
import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import type {CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {runPool, startCutoff} from '@/server/http/pool';
import type {FetchBudget} from '@/server/http/upstream';
import {hasBudget, isUpstreamError} from '@/server/http/upstream';
import {availabilityFor} from './project';
import {watchProviders} from './requests';

export const AVAILABILITY_CONCURRENCY = 6;
export const AVAILABILITY_CUTOFF_MS = 12_000;

export interface AvailabilityResult {
  body: AvailabilityResponse;
  source: CachedSource;
}

export async function loadAvailability(region: RegionCode, keys: readonly TitleKey[], signal: AbortSignal,
  budget?: FetchBudget): Promise<AvailabilityResult> {
  const items: AvailabilityResponse['items'] = {};
  const sources: CachedSource[] = [];
  const done = new Set<TitleKey>();
  const cutoff = startCutoff(AVAILABILITY_CUTOFF_MS);
  const stop = () => cutoff.signal.aborted || signal.aborted || !hasBudget(budget);
  try {
    await Promise.race([
      runPool(keys, {limit: AVAILABILITY_CONCURRENCY, stop}, async (key) => {
        const parsed = parseTitleKey(key);
        if (parsed === null) return;
        try {
          const providers = await watchProviders(parsed.type, parsed.id)(signal, budget);
          if (cutoff.signal.aborted) return;
          items[key] = availabilityFor(providers.value.results, region);
          sources.push(providers.source);
          done.add(key);
        } catch (error) {
          if (cutoff.signal.aborted || !isUpstreamError(error, 'not_found')) return;
          items[key] = null;
          done.add(key);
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
