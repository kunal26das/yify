import type {CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from './catalog';
import {isCatalogGenre, isCatalogOrder, isCatalogQuality, isCatalogSort, MAX_MINIMUM_RATING} from './catalog';
import {MAX_TITLE_ID} from './keys';
import type {SearchUrlState} from './search';

export type LegacyParams = Record<string, string | string[] | undefined>;

const MAX_QUERY_LENGTH = 100;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const SHOW_DIGITS = /^(?:tt)?(\d{1,10})$/i;
const MOVIE_ID = /^[1-9]\d{0,9}$/;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

function legacyQuery(value: string): string {
  return Array.from(value.replace(CONTROL_CHARACTERS, '').trim()).slice(0, MAX_QUERY_LENGTH).join('').trim();
}

function legacyRating(value: string): number | null {
  if (!/^\d{1,2}(?:\.\d+)?$/.test(value)) return null;
  const rating = Math.floor(Number(value));
  return rating > 0 && rating <= MAX_MINIMUM_RATING ? rating : null;
}

function legacyGenre(value: string): CatalogGenre | null {
  const slug = value.toLowerCase();
  return isCatalogGenre(slug) ? slug : null;
}

function legacyQuality(value: string): CatalogQuality | null {
  return isCatalogQuality(value) ? value : null;
}

function legacySort(value: string): CatalogSort | null {
  return isCatalogSort(value) ? value : null;
}

function legacyOrder(value: string): CatalogOrder | null {
  return isCatalogOrder(value) ? value : null;
}

export function legacyMoviesToSearch(params: LegacyParams): SearchUrlState {
  return {
    q: legacyQuery(first(params.query)),
    genre: legacyGenre(first(params.genre)),
    quality: legacyQuality(first(params.quality)),
    rating: legacyRating(first(params.minimum_rating)),
    sort: legacySort(first(params.sort_by)),
    order: legacyOrder(first(params.order_by)),
  };
}

export function showNumberFromDigits(digits: string): number | null {
  const match = SHOW_DIGITS.exec(digits.trim());
  if (!match) return null;
  const number = Number(match[1]);
  return number >= 1 && number <= MAX_TITLE_ID ? number : null;
}

export function legacyMovieId(value: string): number | null {
  const raw = value.trim();
  if (!MOVIE_ID.test(raw)) return null;
  const id = Number(raw);
  return id <= MAX_TITLE_ID ? id : null;
}
