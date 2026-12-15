import type {EntryKey, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import type {OfferType, Provider, RegionAvailability} from '@/core/domain/providers';

export const STREAMING_OFFERS: readonly OfferType[] = ['stream', 'free', 'ads'];
export const WATCHLIST_AVAILABILITY_LIMIT = 50;

export interface WatchlistServiceMatch {
  key: TitleKey;
  entry: LibraryEntry;
  provider: Provider;
}

export interface WatchlistOnServices {
  matches: readonly WatchlistServiceMatch[];
  providers: ReadonlyMap<EntryKey, Provider>;
  status: 'loading' | 'ready' | 'error';
  updatedAt: number | null;
}

export interface AvailabilityLookup {
  byKey: ReadonlyMap<TitleKey, RegionAvailability | null>;
  pending: number;
  failed: number;
  updatedAt: number | null;
}

export function serviceProvider(availability: RegionAvailability | null | undefined, services: readonly number[]): Provider | null {
  if (availability === null || availability === undefined) return null;
  const mine = new Set(services);
  let best: Provider | null = null;
  let bestRank: readonly [number, number] = [Infinity, Infinity];
  for (let offerIndex = 0; offerIndex < STREAMING_OFFERS.length; offerIndex += 1) {
    for (const provider of availability.offers[STREAMING_OFFERS[offerIndex]]) {
      if (mine.size > 0 && !mine.has(provider.id)) continue;
      const better = provider.priority < bestRank[0] || (provider.priority === bestRank[0] && offerIndex < bestRank[1]);
      if (!better) continue;
      best = provider;
      bestRank = [provider.priority, offerIndex];
    }
  }
  return best;
}

export function serviceNames(services: readonly number[], catalog: readonly Provider[]): string[] {
  const names = new Map(catalog.map((provider) => [provider.id, provider.name]));
  return services.flatMap((id) => {
    const name = names.get(id);
    return name === undefined ? [] : [name];
  });
}

export function availabilityEntries(entries: readonly LibraryEntry[]): readonly LibraryEntry[] {
  return entries
    .filter((entry) => parseTitleKey(entry.key) !== null)
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, WATCHLIST_AVAILABILITY_LIMIT);
}

export function titleKeysOf(entries: readonly LibraryEntry[]): TitleKey[] {
  const keys: TitleKey[] = [];
  for (const entry of entries) {
    const parsed = parseTitleKey(entry.key);
    if (parsed !== null) keys.push(parsed.key);
  }
  return keys;
}

export function sameEntries(a: readonly LibraryEntry[], b: readonly LibraryEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry.key === b[index].key && entry.addedAt === b[index].addedAt);
}

export function matchWatchlist(entries: readonly LibraryEntry[], lookup: AvailabilityLookup, services: readonly number[]): WatchlistOnServices {
  const matches: WatchlistServiceMatch[] = [];
  const providers = new Map<EntryKey, Provider>();
  for (const entry of entries) {
    const parsed = parseTitleKey(entry.key);
    if (parsed === null) continue;
    const provider = serviceProvider(lookup.byKey.get(parsed.key), services);
    if (provider === null) continue;
    matches.push({key: parsed.key, entry, provider});
    providers.set(entry.key, provider);
  }
  let status: WatchlistOnServices['status'] = 'ready';
  if (lookup.pending > 0) status = 'loading';
  else if (lookup.failed > 0 && lookup.failed === entries.length) status = 'error';
  return {matches, providers, status, updatedAt: lookup.updatedAt};
}
