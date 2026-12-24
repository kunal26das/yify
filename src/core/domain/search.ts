import type {CatalogFilters, CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from './catalog';
import {DEFAULT_CATALOG_FILTERS} from './catalog';

export interface Paged<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}

export interface SearchUrlState {
  q: string;
  genre: CatalogGenre | null;
  quality: CatalogQuality | null;
  rating: number | null;
  sort: CatalogSort | null;
  order: CatalogOrder | null;
}

export type SearchFilterState = Omit<SearchUrlState, 'q'>;

export const DEFAULT_SEARCH_URL_STATE: SearchUrlState = {
  q: '',
  genre: null,
  quality: null,
  rating: null,
  sort: null,
  order: null,
};

export function hasSearchFilters(state: SearchFilterState): boolean {
  return state.genre !== null || state.quality !== null || state.rating !== null || state.sort !== null || state.order !== null;
}

export function searchFilters(state: SearchFilterState): CatalogFilters {
  return {
    genre: state.genre,
    quality: state.quality,
    minimumRating: state.rating ?? DEFAULT_CATALOG_FILTERS.minimumRating,
    sort: state.sort ?? DEFAULT_CATALOG_FILTERS.sort,
    order: state.order ?? DEFAULT_CATALOG_FILTERS.order,
  };
}

export function filterState(filters: CatalogFilters): SearchFilterState {
  return {
    genre: filters.genre,
    quality: filters.quality,
    rating: filters.minimumRating > 0 ? filters.minimumRating : null,
    sort: filters.sort,
    order: filters.order,
  };
}

function queryValue(value: string): string {
  return encodeURIComponent(value).replace(/%2C/gi, ',');
}

export function searchPath(state: Partial<SearchUrlState>): string {
  const full: SearchUrlState = {...DEFAULT_SEARCH_URL_STATE, ...state};
  const params: [string, string][] = [];
  if (full.q) params.push(['q', full.q]);
  if (full.genre !== null) params.push(['genre', full.genre]);
  if (full.quality !== null) params.push(['quality', full.quality]);
  if (full.rating !== null) params.push(['rating', String(full.rating)]);
  if (full.sort !== null) params.push(['sort', full.sort]);
  if (full.order !== null) params.push(['order', full.order]);
  const query = params.map(([key, value]) => `${key}=${queryValue(value)}`).join('&');
  return query ? `/search?${query}` : '/search';
}
