import type {ResolvedTitle} from '@/core/domain/api';
import type {LegacyKey} from '@/core/domain/keys';
import type {Resolutions} from '@/core/domain/legacy/rekey';
import {readValue, writeValue} from '@/core/storage/json';
import type {LegacyResolution, MigrationState} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {createStore} from '@/core/store/createStore';

export const INITIAL_MIGRATION: MigrationState = {localV1: 'pending', completedAt: null, resolutions: {}, v1CleanupAt: null, noticeShown: false};

export const migrationStore = createStore<MigrationState>({
  load: () => readValue(kv, KEYS.migration, CODECS.migration) ?? INITIAL_MIGRATION,
  save: (state) => {
    writeValue(kv, KEYS.migration, CODECS.migration, state);
  },
  serverState: INITIAL_MIGRATION,
});

export function isResolved(resolution: LegacyResolution | undefined): resolution is ResolvedTitle {
  return resolution !== undefined && !('unresolved' in resolution);
}

const resolutionCache = new WeakMap<MigrationState, Resolutions>();

export function resolutionsOf(state: MigrationState): Resolutions {
  const cached = resolutionCache.get(state);
  if (cached !== undefined) return cached;
  const map = new Map<LegacyKey, ResolvedTitle>();
  for (const [key, resolution] of Object.entries(state.resolutions) as [LegacyKey, LegacyResolution | undefined][]) {
    if (isResolved(resolution)) map.set(key, resolution);
  }
  resolutionCache.set(state, map);
  return map;
}

export function currentResolutions(): Resolutions {
  return resolutionsOf(migrationStore.get());
}
