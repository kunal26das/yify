import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {CatalogFilters, CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from '@/core/domain/catalog';
import {
  CATALOG_ORDERS, CATALOG_QUALITIES, CATALOG_SORTS, DEFAULT_CATALOG_FILTERS, genreName, MAX_MINIMUM_RATING, ORDER_LABELS, QUALITY_LABELS, SORT_LABELS,
} from '@/core/domain/catalog';
import type {SearchUrlState} from '@/core/domain/search';
import {hasSearchFilters, searchFilters} from '@/core/domain/search';

export type SearchMode = 'search' | 'browse';
export type SheetName = 'genre' | 'quality' | 'rating' | 'sort' | 'order';

export const QUALITY_OPTIONS: readonly {quality: CatalogQuality; label: string}[] = CATALOG_QUALITIES.map((quality) => ({quality, label: QUALITY_LABELS[quality]}));
export const SORT_OPTIONS: readonly {sort: CatalogSort; label: string}[] = CATALOG_SORTS.map((sort) => ({sort, label: SORT_LABELS[sort]}));
export const ORDER_OPTIONS: readonly {order: CatalogOrder; label: string}[] = CATALOG_ORDERS.map((order) => ({order, label: ORDER_LABELS[order]}));

export const RATING_OPTIONS: readonly number[] = Array.from({length: MAX_MINIMUM_RATING}, (_, index) => index + 1);

export function hasQuery(state: SearchUrlState): boolean {
  return normalizeSearchQuery(state.q).length > 0;
}

export function searchMode(state: SearchUrlState): SearchMode {
  return hasQuery(state) ? 'search' : 'browse';
}

export function activeFilterCount(state: SearchUrlState): number {
  return [state.genre, state.quality, state.rating, state.sort, state.order].filter((value) => value !== null).length;
}

export function hasFilters(state: SearchUrlState): boolean {
  return hasSearchFilters(state);
}

export function effectiveFilters(state: SearchUrlState): CatalogFilters {
  return searchFilters(state);
}

export function withQuery(state: SearchUrlState, q: string): SearchUrlState {
  return {...state, q};
}

export function withoutFilters(state: SearchUrlState): SearchUrlState {
  return {q: state.q, genre: null, quality: null, rating: null, sort: null, order: null};
}

export function withGenre(state: SearchUrlState, genre: CatalogGenre | null): SearchUrlState {
  return {...state, genre};
}

export function withQuality(state: SearchUrlState, quality: CatalogQuality | null): SearchUrlState {
  return {...state, quality};
}

export function withRating(state: SearchUrlState, rating: number | null): SearchUrlState {
  return {...state, rating: rating !== null && rating > 0 ? rating : null};
}

export function withSort(state: SearchUrlState, sort: CatalogSort): SearchUrlState {
  return {...state, sort};
}

export function withOrder(state: SearchUrlState, order: CatalogOrder): SearchUrlState {
  return {...state, order};
}

export function seededState(state: SearchUrlState, defaults: CatalogFilters): SearchUrlState {
  if (hasFilters(state)) return state;
  const seeded: SearchUrlState = {
    q: state.q,
    genre: defaults.genre,
    quality: defaults.quality,
    rating: defaults.minimumRating > 0 ? defaults.minimumRating : null,
    sort: defaults.sort === DEFAULT_CATALOG_FILTERS.sort ? null : defaults.sort,
    order: defaults.order === DEFAULT_CATALOG_FILTERS.order ? null : defaults.order,
  };
  return hasFilters(seeded) ? seeded : state;
}

export function genreLabel(genre: CatalogGenre | null): string | null {
  return genre === null ? null : genreName(genre);
}

export function qualityLabel(quality: CatalogQuality | null): string | null {
  return quality === null ? null : QUALITY_LABELS[quality];
}

export function ratingLabel(rating: number | null): string | null {
  return rating === null || rating <= 0 ? null : `${rating}+`;
}

export function sortLabel(sort: CatalogSort): string {
  return SORT_LABELS[sort];
}

export function orderLabel(order: CatalogOrder): string {
  return ORDER_LABELS[order];
}
