import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {CatalogFilters} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';

export interface CanonicalFilters {
  genre?: string;
  quality?: string;
  rating?: number;
  sort?: string;
  order?: string;
}

export function canonicalFilters(filters: CatalogFilters): CanonicalFilters {
  const canonical: CanonicalFilters = {};
  if (filters.genre !== null) canonical.genre = filters.genre;
  if (filters.quality !== null) canonical.quality = filters.quality;
  if (filters.minimumRating > 0) canonical.rating = filters.minimumRating;
  if (filters.sort !== 'date_added') canonical.sort = filters.sort;
  if (filters.order !== 'desc') canonical.order = filters.order;
  return canonical;
}

export const queryKeys = {
  home: () => ['v2', 'home'] as const,
  discover: (filters: CatalogFilters) => ['v2', 'discover', canonicalFilters(filters)] as const,
  discoverPage: (filters: CatalogFilters, page: number) => ['v2', 'discover-page', canonicalFilters(filters), page] as const,
  search: (q: string, filters: CatalogFilters) => ['v2', 'search', normalizeSearchQuery(q), canonicalFilters(filters)] as const,
  title: (key: TitleKey) => ['v2', 'title', key] as const,
  facts: (key: TitleKey) => ['v2', 'facts', key] as const,
  releases: (key: TitleKey) => ['v2', 'releases', key] as const,
  season: (key: TitleKey, season: number) => ['v2', 'season', key, season] as const,
  shows: () => ['v2', 'shows'] as const,
  regions: () => ['v2', 'regions'] as const,
  providers: (region: RegionCode) => ['v2', 'providers', region] as const,
  availability: (region: RegionCode, key: TitleKey) => ['v2', 'availability', region, key] as const,
  find: (imdbId: string) => ['v2', 'find', imdbId] as const,
  geo: () => ['v2', 'geo'] as const,
};
