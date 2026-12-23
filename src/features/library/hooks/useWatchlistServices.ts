import type {UseQueryResult} from '@tanstack/react-query';
import {useQueries} from '@tanstack/react-query';
import {useCallback, useMemo} from 'react';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import type {Provider, RegionAvailability} from '@/core/domain/providers';
import {availabilityQueryOptions} from '@/core/query/options';
import {useEffectiveRegion, useResolvedRegion} from '@/features/settings/public/region';
import {useMyServices} from '@/features/settings/public/streaming';

export const SERVICES_CHECK_LIMIT = 50;

export interface WatchlistServices {
  providerFor(key: EntryKey): Provider | null;
  onServices(key: EntryKey): boolean;
  updatedAt: number | null;
}

const WATCHABLE = ['stream', 'free', 'ads'] as const;

export function firstServiceProvider(availability: RegionAvailability, services: readonly number[]): Provider | null {
  const chosen = new Set(services);
  const candidates: Provider[] = [];
  for (const type of WATCHABLE) {
    for (const provider of availability.offers[type] ?? []) {
      if (chosen.size === 0 || chosen.has(provider.id)) candidates.push(provider);
    }
  }
  if (candidates.length === 0) return null;
  return candidates.reduce((best, provider) => (provider.priority < best.priority ? provider : best));
}

export function servicesCheckKeys(entries: readonly LibraryEntry[]): TitleKey[] {
  const keys: TitleKey[] = [];
  const ordered = [...entries].sort((a, b) => b.addedAt - a.addedAt);
  for (const entry of ordered) {
    const parsed = parseTitleKey(entry.key);
    if (parsed !== null) keys.push(parsed.key);
    if (keys.length >= SERVICES_CHECK_LIMIT) break;
  }
  return keys;
}

interface Combined {
  providers: ReadonlyMap<EntryKey, Provider>;
  updatedAt: number | null;
}

export function useWatchlistServices(entries: readonly LibraryEntry[]): WatchlistServices {
  const region = useEffectiveRegion();
  const resolved = useResolvedRegion() !== null;
  const services = useMyServices(region);
  const keys = useMemo(() => servicesCheckKeys(entries), [entries]);
  const combine = useCallback((results: readonly UseQueryResult<RegionAvailability | null>[]): Combined => {
    const providers = new Map<EntryKey, Provider>();
    let updatedAt: number | null = null;
    results.forEach((result, index) => {
      const key = keys[index];
      if (key === undefined || result.data === undefined || result.data === null) return;
      updatedAt = Math.max(updatedAt ?? 0, result.dataUpdatedAt);
      const provider = firstServiceProvider(result.data, services);
      if (provider !== null) providers.set(key, provider);
    });
    return {providers, updatedAt};
  }, [keys, services]);
  const combined = useQueries({queries: keys.map((key) => ({...availabilityQueryOptions(region, key), enabled: resolved})), combine});
  return useMemo(() => ({
    providerFor: (key: EntryKey) => combined.providers.get(key) ?? null,
    onServices: (key: EntryKey) => combined.providers.has(key),
    updatedAt: combined.updatedAt,
  }), [combined]);
}
