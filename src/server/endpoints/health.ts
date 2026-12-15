import type {HealthResponse} from '@/core/domain/api';
import {fixturesEnabled, legacyCatalogMode, tmdbKeySource} from '@/server/env';
import {clock} from '@/server/http/clock';
import {queryParams} from '@/server/http/params';
import type {ResponseSource} from '@/server/http/respond';
import {KB, withApi} from '@/server/http/respond';
import {getServerState} from '@/server/http/state';
import {UpstreamError} from '@/server/http/upstream';
import {probeLegacy} from '@/server/legacy/probe';
import {probeTmdb} from '@/server/tmdb/client';

export const PROBE_TTL_MS = 60_000;

interface Probe {
  ok: boolean;
  source: ResponseSource;
}

async function probe(name: 'tmdb' | 'legacy', run: () => Promise<boolean>): Promise<Probe> {
  const {probes} = getServerState();
  const now = clock().now();
  const known = probes.get(name);
  if (known !== undefined && now >= known.checkedAt && now - known.checkedAt < PROBE_TTL_MS) return {ok: known.ok, source: 'memory'};
  const ok = await run();
  probes.set(name, {checkedAt: clock().now(), ok});
  return {ok, source: 'upstream'};
}

export const healthRoute = withApi('health', {deadlineMs: 12_000, maxBytes: KB}, async ({url, signal, budget}) => {
  queryParams(url, []);
  if (fixturesEnabled()) {
    const body: HealthResponse = {v: 2, ok: true, upstream: 'ok', legacy: 'ok', tmdbKey: 'fixtures'};
    return {body, policy: 'private', source: 'fixture'};
  }
  const legacyOn = legacyCatalogMode() === 'on';
  const [tmdb, legacy] = await Promise.all([
    probe('tmdb', () => probeTmdb(signal, budget)),
    legacyOn ? probe('legacy', () => probeLegacy(signal, budget)) : Promise.resolve<Probe>({ok: true, source: 'memory'}),
  ]);
  const tmdbKey = tmdbKeySource();
  if (!tmdb.ok || !legacy.ok || tmdbKey !== 'env') throw new UpstreamError('unavailable', null, 30);
  const body: HealthResponse = {v: 2, ok: true, upstream: 'ok', legacy: legacyOn ? 'ok' : 'retired', tmdbKey};
  return {body, policy: 'private', source: tmdb.source === 'upstream' || legacy.source === 'upstream' ? 'upstream' : 'memory'};
});
