import type {CatalogFilters, CatalogGenre, GenreRailId, MovieRailId} from '@/core/domain/catalog';
import {CATALOG_GENRES, DEFAULT_CATALOG_FILTERS, GENRE_RAIL_SIZE, genreRailId, genreRailQuery} from '@/core/domain/catalog';
import {searchHref} from '@/core/navigation/hrefs';

export type ShelfId = MovieRailId | GenreRailId;
export type ShelfVariant = 'landscape' | 'ranked' | 'poster';
export type ShelfSource = 'home' | 'discover';

export interface HomeShelf {
  id: ShelfId;
  title: string;
  subtitle: string | null;
  variant: ShelfVariant;
  size: number;
  filters: CatalogFilters;
  markNew: boolean;
  source: ShelfSource;
}

export type HomeSectionId = 'hero' | ShelfId | 'latest-episodes' | 'watchlist';

export type HomeSectionSpec =
  | {id: 'hero'; kind: 'hero'}
  | {id: ShelfId; kind: 'shelf'; shelf: HomeShelf}
  | {id: 'latest-episodes'; kind: 'shows'; title: string; seeAll: string}
  | {id: 'watchlist'; kind: 'watchlist'; title: string; seeAll: string};

export const RAIL_SIZE = 20;
export const TOP_TEN_SIZE = 10;
export const SHOWS_HREF = '/shows';
export const LIBRARY_HREF = '/library';

function filters(overrides: Partial<CatalogFilters>): CatalogFilters {
  return {...DEFAULT_CATALOG_FILTERS, ...overrides};
}

function genreShelf(genre: CatalogGenre, title: string): HomeShelf {
  const query = genreRailQuery(genre);
  return {
    id: genreRailId(genre),
    title,
    subtitle: null,
    variant: 'poster',
    size: GENRE_RAIL_SIZE,
    filters: filters({genre: query.genre, quality: query.quality, minimumRating: query.minimumRating, sort: query.sort, order: query.order}),
    markNew: false,
    source: 'discover',
  };
}

export const HOME_SHELVES: readonly HomeShelf[] = [
  {id: 'just-added', title: 'Just Added', subtitle: 'Fresh from the catalog', variant: 'landscape', size: RAIL_SIZE, filters: filters({sort: 'date_added'}), markNew: true, source: 'home'},
  {id: 'top-10', title: 'Top 10 of All Time', subtitle: null, variant: 'ranked', size: TOP_TEN_SIZE, filters: filters({sort: 'download_count'}), markNew: false, source: 'home'},
  {id: 'uhd', title: '4K Ultra HD', subtitle: 'Pristine 2160p transfers', variant: 'poster', size: RAIL_SIZE, filters: filters({quality: '2160p', sort: 'download_count'}), markNew: false, source: 'home'},
  {id: 'top-rated', title: 'Critically Acclaimed', subtitle: 'The highest-rated titles in the catalog', variant: 'poster', size: RAIL_SIZE, filters: filters({minimumRating: 7, sort: 'rating'}), markNew: false, source: 'home'},
  {id: 'loved', title: 'Loved by Viewers', subtitle: null, variant: 'poster', size: RAIL_SIZE, filters: filters({sort: 'like_count'}), markNew: false, source: 'home'},
  ...CATALOG_GENRES.map((genre) => genreShelf(genre.slug, genre.name)),
];

export const DISCOVER_SHELVES: readonly HomeShelf[] = HOME_SHELVES.filter((shelf) => shelf.source === 'discover');

function shelfSection(shelf: HomeShelf): HomeSectionSpec {
  return {id: shelf.id, kind: 'shelf', shelf};
}

export const HOME_SECTIONS: readonly HomeSectionSpec[] = [
  {id: 'hero', kind: 'hero'},
  ...HOME_SHELVES.slice(0, 1).map(shelfSection),
  {id: 'latest-episodes', kind: 'shows', title: 'Just Added Episodes', seeAll: SHOWS_HREF},
  ...HOME_SHELVES.slice(1).map(shelfSection),
  {id: 'watchlist', kind: 'watchlist', title: 'Watchlist', seeAll: LIBRARY_HREF},
];

export function shelfHref(shelf: Pick<HomeShelf, 'filters'>): string {
  const {genre, quality, minimumRating, sort, order} = shelf.filters;
  return searchHref({genre, quality, rating: minimumRating > 0 ? minimumRating : null, sort, order: order === DEFAULT_CATALOG_FILTERS.order ? null : order});
}
