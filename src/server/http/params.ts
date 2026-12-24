import type {ApiErrorCode, AvailabilityRequest} from '@/core/domain/api';
import {MAX_FACTS_IDS, MAX_FIND_IDS} from '@/core/domain/api';
import type {CatalogQuery} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_QUERY, isCatalogGenre, isCatalogOrder, isCatalogQuality, isCatalogSort} from '@/core/domain/catalog';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {MAX_TITLE_ID, parseTitleKey} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import {BodyTooLargeError, declaredLength, readBytes, utf8} from './body';

export type RequestErrorStatus = 400 | 404 | 405 | 413;

export class RequestError extends Error {
  readonly status: RequestErrorStatus;
  readonly code: ApiErrorCode;

  constructor(status: RequestErrorStatus, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
    this.code = code;
  }
}

export function invalidRequest(message: string): RequestError {
  return new RequestError(400, 'invalid_request', message);
}

export function notFound(message: string = 'The resource was not found.'): RequestError {
  return new RequestError(404, 'not_found', message);
}

export function methodNotAllowed(message: string = 'The method is not allowed.'): RequestError {
  return new RequestError(405, 'method_not_allowed', message);
}

export function payloadTooLarge(message: string = 'The request body is too large.'): RequestError {
  return new RequestError(413, 'payload_too_large', message);
}

export const MAX_BODY_BYTES = 16_384;
export const MAX_PAGE = 500;
export const MAX_SEASON = 500;
export const MAX_AVAILABILITY_KEYS = 40;
export const IMAGE_SIZES = ['w92', 'w154', 'w185', 'w300', 'w342', 'w500', 'w780', 'w1280', 'h632'] as const;
export type ImageSizeParam = (typeof IMAGE_SIZES)[number];

const REGION = /^[A-Z]{2}$/;
const ID = /^[1-9]\d{0,9}$/;
const SEASON = /^(0|[1-9]\d{0,2})$/;
const PAGE = /^[1-9]\d{0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const MINIMUM_RATING = /^[0-9]$/;
const IMDB_ID = /^tt\d{7,10}$/;
const IMAGE_FILE = /^[A-Za-z0-9_-]{6,80}\.(jpg|jpeg|png)$/;

export function queryParams(url: URL, allowed: readonly string[]): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of new Set(url.searchParams.keys())) {
    if (!allowed.includes(key)) throw invalidRequest(`Unknown parameter: ${key.slice(0, 40)}`);
    const values = url.searchParams.getAll(key);
    if (values.length > 1) throw invalidRequest(`Duplicated parameter: ${key}`);
    params[key] = values[0];
  }
  return params;
}

export function regionParam(value: string | undefined): RegionCode {
  if (value === undefined || !REGION.test(value)) throw invalidRequest('region must be two upper-case letters.');
  return value;
}

export function optionalRegionParam(value: string | undefined): RegionCode | null {
  return value === undefined ? null : regionParam(value);
}

export function mediaTypeParam(value: string | undefined): MediaType {
  if (value === 'movie' || value === 'tv') return value;
  throw invalidRequest('type must be movie or tv.');
}

export function idParam(value: string | undefined): number {
  if (value === undefined || !ID.test(value) || Number(value) > MAX_TITLE_ID) throw invalidRequest('Invalid title id.');
  return Number(value);
}

export function seasonParam(value: string | undefined): number {
  if (value === undefined || !SEASON.test(value) || Number(value) > MAX_SEASON) throw invalidRequest('season is out of range.');
  return Number(value);
}

export function pageParam(value: string | undefined): number {
  if (value === undefined) return 1;
  if (!PAGE.test(value) || Number(value) > MAX_PAGE) throw invalidRequest('page is out of range.');
  return Number(value);
}

export function searchQueryParam(value: string | undefined): string {
  const query = (value ?? '').trim().replace(/\s+/g, ' ');
  if (query.length < 1 || query.length > 100 || CONTROL.test(value ?? '')) throw invalidRequest('q must have 1 to 100 characters.');
  return query;
}

export function imdbIdParam(value: string | undefined): string {
  if (value === undefined || !IMDB_ID.test(value)) throw invalidRequest('imdbId must look like tt0133093.');
  return value;
}

export function imdbIdsParam(value: string | undefined): string[] {
  if (value === undefined || value === '') throw invalidRequest('ids must list at least one IMDb id.');
  if (value.length > MAX_FIND_IDS * 13) throw invalidRequest(`At most ${MAX_FIND_IDS} ids are allowed.`);
  const ids = value.split(',');
  if (ids.length > MAX_FIND_IDS) throw invalidRequest(`At most ${MAX_FIND_IDS} ids are allowed.`);
  for (let index = 0; index < ids.length; index += 1) {
    if (!IMDB_ID.test(ids[index])) throw invalidRequest('ids must be IMDb ids like tt0133093, separated by commas.');
    if (index > 0 && ids[index - 1] >= ids[index]) throw invalidRequest('ids must be distinct and in sorted order.');
  }
  return ids;
}

export function titleIdsParam(value: string | undefined): number[] {
  if (value === undefined || value === '') throw invalidRequest('ids must list at least one movie id.');
  if (value.length > MAX_FACTS_IDS * 11) throw invalidRequest(`At most ${MAX_FACTS_IDS} ids are allowed.`);
  const parts = value.split(',');
  if (parts.length > MAX_FACTS_IDS) throw invalidRequest(`At most ${MAX_FACTS_IDS} ids are allowed.`);
  const ids: number[] = [];
  for (const part of parts) {
    if (!ID.test(part) || Number(part) > MAX_TITLE_ID) throw invalidRequest('ids must be movie ids like 38698, separated by commas.');
    const id = Number(part);
    if (ids.length > 0 && ids[ids.length - 1] >= id) throw invalidRequest('ids must be distinct and in ascending order.');
    ids.push(id);
  }
  return ids;
}

export function imageSizeParam(value: string | undefined): ImageSizeParam {
  const size = IMAGE_SIZES.find((item) => item === value);
  if (size === undefined) throw invalidRequest('size is not a supported image size.');
  return size;
}

export function imageFileParam(value: string | undefined): string {
  if (value === undefined || !IMAGE_FILE.test(value)) throw invalidRequest('file is not a valid image file.');
  return value;
}

export const CATALOG_QUERY_PARAMS = ['genre', 'quality', 'rating', 'sort', 'order', 'page'] as const;

function choice<T extends string>(value: string | undefined, name: string, valid: (candidate: unknown) => candidate is T): T | null {
  if (value === undefined) return null;
  if (!valid(value)) throw invalidRequest(`${name} is not a supported value.`);
  return value;
}

export function minimumRatingParam(value: string | undefined): number {
  if (value === undefined) return DEFAULT_CATALOG_QUERY.minimumRating;
  if (!MINIMUM_RATING.test(value)) throw invalidRequest('rating must be a whole number from 0 to 9.');
  return Number(value);
}

export function catalogQueryParams(url: URL, extra: readonly string[] = []): {query: CatalogQuery; params: Record<string, string>} {
  const params = queryParams(url, [...CATALOG_QUERY_PARAMS, ...extra]);
  return {
    params,
    query: {
      genre: choice(params.genre, 'genre', isCatalogGenre),
      quality: choice(params.quality, 'quality', isCatalogQuality),
      minimumRating: minimumRatingParam(params.rating),
      sort: choice(params.sort, 'sort', isCatalogSort) ?? DEFAULT_CATALOG_QUERY.sort,
      order: choice(params.order, 'order', isCatalogOrder) ?? DEFAULT_CATALOG_QUERY.order,
      page: pageParam(params.page),
    },
  };
}

export async function readJsonBody(request: Request, maxBytes: number = MAX_BODY_BYTES, signal?: AbortSignal): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!/^application\/json(\s*;|$)/i.test(type.trim())) throw invalidRequest('Content-Type must be application/json.');
  const declared = declaredLength(request.headers);
  if (declared !== null && declared > maxBytes) throw payloadTooLarge();
  let bytes: Uint8Array;
  try {
    bytes = await readBytes(request.body, maxBytes, signal);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof BodyTooLargeError) throw payloadTooLarge();
    throw invalidRequest('The body could not be read.');
  }
  try {
    return JSON.parse(utf8(bytes));
  } catch {
    throw invalidRequest('The body is not valid JSON.');
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function onlyKeys(data: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of Object.keys(data)) {
    if (!keys.includes(key)) throw invalidRequest(`Unknown field: ${key.slice(0, 40)}`);
  }
}

export function availabilityRequest(body: unknown): AvailabilityRequest {
  const data = record(body);
  if (data === null || !Array.isArray(data.keys)) throw invalidRequest('The body must hold region and keys.');
  onlyKeys(data, ['region', 'keys']);
  const region = regionParam(typeof data.region === 'string' ? data.region : undefined);
  if (data.keys.length > MAX_AVAILABILITY_KEYS) throw payloadTooLarge(`At most ${MAX_AVAILABILITY_KEYS} keys are allowed.`);
  const keys: TitleKey[] = [];
  for (const value of data.keys) {
    const parsed = typeof value === 'string' ? parseTitleKey(value) : null;
    if (parsed === null || keys.includes(parsed.key)) throw invalidRequest('keys must be distinct title keys.');
    keys.push(parsed.key);
  }
  if (keys.length === 0) throw invalidRequest('keys must not be empty.');
  return {region, keys};
}
