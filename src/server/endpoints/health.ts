import type {HealthResponse} from '@/core/domain/api';
import {createMovieRepository} from '@/server/catalog/sourceRepositories';
import {catalogEnvironment, fixturesEnabled} from '@/server/env';
import {clock, timer} from '@/server/http/clock';
import {queryParams} from '@/server/http/params';
import type {ResponseSource} from '@/server/http/respond';
import {KB, withApi} from '@/server/http/respond';
import {getServerState} from '@/server/http/state';
import type {FetchBudget} from '@/server/http/upstream';
import {spend, UpstreamError} from '@/server/http/upstream';

export const PROBE_TTL_MS = 60_000;
export const PROBE_TIMEOUT_MS = 3000;

interface Probe {
  ok: boolean;
  source: ResponseSource;
}

export async function probeCatalog(signal: AbortSignal, budget?: FetchBudget): Promise<boolean> {
  const deadline = timer(PROBE_TIMEOUT_MS);
  try {
    spend(budget);
    const movies = createMovieRepository(catalogEnvironment(), {signal: AbortSignal.any([signal, deadline.signal])});
    await movies.listMovies({page: 1, limit: 1});
    return true;
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  } finally {
    deadline.cancel();
  }
}

async function probe(run: () => Promise<boolean>): Promise<Probe> {
  const {probes} = getServerState();
  const now = clock().now();
  const known = probes.get('catalog');
  if (known !== undefined && now >= known.checkedAt && now - known.checkedAt < PROBE_TTL_MS) return {ok: known.ok, source: 'memory'};
  const ok = await run();
  probes.set('catalog', {checkedAt: clock().now(), ok});
  return {ok, source: 'upstream'};
}

export const healthRoute = withApi('health', {deadlineMs: 12_000, maxBytes: KB}, async ({url, signal, budget}) => {
  queryParams(url, []);
  const body: HealthResponse = {v: 2, ok: true, upstream: 'ok'};
  if (fixturesEnabled()) return {body, policy: 'private', source: 'fixture'};
  const catalog = await probe(() => probeCatalog(signal, budget));
  if (!catalog.ok) throw new UpstreamError('unavailable', null, 30);
  return {body, policy: 'private', source: catalog.source};
});
