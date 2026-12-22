import type {CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from '@/core/domain/catalog';
import {isCatalogGenre, isCatalogOrder, isCatalogQuality, isCatalogSort, MAX_MINIMUM_RATING} from '@/core/domain/catalog';
import type {SearchUrlState} from '@/core/domain/search';
import {searchPath} from '@/core/domain/search';
import type {UrlCodec, UrlParams} from './urlState';

export type {SearchUrlState};

export type SearchUrlInput = {readonly [K in keyof SearchUrlState]?: unknown};

export const SEARCH_URL_KEYS = ['q', 'genre', 'quality', 'rating', 'sort', 'order'] as const;

const MAX_QUERY_LENGTH = 100;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const RATING = /^[1-9]$/;

function isLoneSurrogate(character: string): boolean {
  const code = character.charCodeAt(0);
  return character.length === 1 && code >= 0xd800 && code <= 0xdfff;
}

function cleanQuery(value: unknown): string {
  if (typeof value !== 'string') return '';
  const characters = Array.from(value.replace(CONTROL_CHARACTERS, '')).filter((character) => !isLoneSurrogate(character));
  return characters.slice(0, MAX_QUERY_LENGTH).join('');
}

function cleanGenre(value: unknown): CatalogGenre | null {
  return isCatalogGenre(value) ? value : null;
}

function cleanQuality(value: unknown): CatalogQuality | null {
  return isCatalogQuality(value) ? value : null;
}

function cleanRating(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MINIMUM_RATING ? value : null;
}

function cleanSort(value: unknown): CatalogSort | null {
  return isCatalogSort(value) ? value : null;
}

function cleanOrder(value: unknown): CatalogOrder | null {
  return isCatalogOrder(value) ? value : null;
}

export function normalizeSearchUrlState(input: SearchUrlInput): SearchUrlState {
  return {
    q: cleanQuery(input.q),
    genre: cleanGenre(input.genre),
    quality: cleanQuality(input.quality),
    rating: cleanRating(input.rating),
    sort: cleanSort(input.sort),
    order: cleanOrder(input.order),
  };
}

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function parseSearchUrl(params: UrlParams): SearchUrlState {
  const rating = firstValue(params.rating);
  return normalizeSearchUrlState({
    q: firstValue(params.q),
    genre: firstValue(params.genre),
    quality: firstValue(params.quality),
    rating: RATING.test(rating) ? Number(rating) : null,
    sort: firstValue(params.sort),
    order: firstValue(params.order),
  });
}

function serializeSearchUrl(state: SearchUrlState): Record<string, string | undefined> {
  const path = searchPath(normalizeSearchUrlState(state));
  const start = path.indexOf('?');
  const present = new Map<string, string>();
  for (const pair of start === -1 ? [] : path.slice(start + 1).split('&')) {
    const separator = pair.indexOf('=');
    present.set(decodeURIComponent(pair.slice(0, separator)), decodeURIComponent(pair.slice(separator + 1)));
  }
  const serialized: Record<string, string | undefined> = {};
  for (const key of SEARCH_URL_KEYS) serialized[key] = present.get(key);
  return serialized;
}

export const searchUrlCodec: UrlCodec<SearchUrlState> = {
  keys: SEARCH_URL_KEYS,
  parse: parseSearchUrl,
  serialize: serializeSearchUrl,
};
