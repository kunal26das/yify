import type {CatalogFilters, CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from '@/core/domain/catalog';
import {
  CATALOG_GENRES, CATALOG_ORDERS, CATALOG_QUALITIES, CATALOG_SORTS, DEFAULT_CATALOG_FILTERS, genreName, MAX_MINIMUM_RATING, ORDER_LABELS, QUALITY_LABELS, SORT_LABELS,
} from '@/core/domain/catalog';

export type BrowseField = 'sort' | 'order' | 'quality' | 'genre' | 'minimumRating';

export interface BrowseOption<T> {
  value: T;
  label: string;
}

export const BROWSE_COPY = {
  screen: 'Browse defaults',
  intro: 'Search starts with these filters. You can still change them on the Search screen.',
  sort: 'Sort by',
  order: 'Order',
  quality: 'Quality',
  genre: 'Genre',
  minimumRating: 'Minimum rating',
  reset: 'Reset to defaults',
  any: 'All',
  anyRating: 'Any',
  unchanged: 'Default',
} as const;

export const BROWSE_FIELDS: readonly BrowseField[] = ['sort', 'order', 'quality', 'genre', 'minimumRating'];

export const SORT_CHOICES: readonly BrowseOption<CatalogSort>[] = CATALOG_SORTS.map((value) => ({value, label: SORT_LABELS[value]}));
export const ORDER_CHOICES: readonly BrowseOption<CatalogOrder>[] = CATALOG_ORDERS.map((value) => ({value, label: ORDER_LABELS[value]}));
export const QUALITY_CHOICES: readonly BrowseOption<CatalogQuality | null>[] = [
  {value: null, label: BROWSE_COPY.any},
  ...CATALOG_QUALITIES.map((value) => ({value, label: QUALITY_LABELS[value]})),
];
export const GENRE_CHOICES: readonly BrowseOption<CatalogGenre | null>[] = [
  {value: null, label: BROWSE_COPY.any},
  ...CATALOG_GENRES.map((genre) => ({value: genre.slug, label: genre.name})),
];
export const RATING_CHOICES: readonly BrowseOption<number>[] = [
  {value: 0, label: BROWSE_COPY.anyRating},
  ...Array.from({length: MAX_MINIMUM_RATING}, (_, index) => ({value: index + 1, label: `${index + 1}+`})),
];

export function fieldTitle(field: BrowseField): string {
  return BROWSE_COPY[field];
}

export function fieldValueLabel(field: BrowseField, filters: CatalogFilters): string {
  if (field === 'sort') return SORT_LABELS[filters.sort];
  if (field === 'order') return ORDER_LABELS[filters.order];
  if (field === 'quality') return filters.quality === null ? BROWSE_COPY.any : QUALITY_LABELS[filters.quality];
  if (field === 'genre') return filters.genre === null ? BROWSE_COPY.any : genreName(filters.genre);
  return filters.minimumRating > 0 ? `${filters.minimumRating}+` : BROWSE_COPY.anyRating;
}

export function changedFields(filters: CatalogFilters): BrowseField[] {
  return BROWSE_FIELDS.filter((field) => filters[field] !== DEFAULT_CATALOG_FILTERS[field]);
}

export function browseSummary(filters: CatalogFilters): string {
  const changed = changedFields(filters);
  if (changed.length === 0) return BROWSE_COPY.unchanged;
  if (changed.length === 1) return fieldValueLabel(changed[0], filters);
  return `${changed.length} changed`;
}
