import type {ImmutableRequest} from 'expo-router/server';
import {INDEXABLE_HOST} from '@/core/config/seo';
import {MAX_TITLE_ID} from '@/core/domain/keys';
import {UpstreamError} from '@/server/http/upstream';
import type {PageKind} from './notFoundHtml';
import {notFoundHtml, unavailableHtml} from './notFoundHtml';
import {notFoundHeaders, REDIRECT_CACHE_CONTROL, unavailableHeaders} from './securityHeaders';

export type PageRequest = ImmutableRequest | undefined;
export type PageParams = Record<string, string | string[]>;

export interface PageId {
  id: number;
  raw: string;
}

const ID_PARAM = /^(\d{1,10})(?:-[a-z0-9-]*)?$/;
const LOADER_DATA_ACCEPT = 'application/json';

export function isLoaderDataRequest(request: PageRequest): boolean {
  return request?.headers.get('accept')?.trim().toLowerCase() === LOADER_DATA_ACCEPT;
}

export function publicHost(request: PageRequest): string {
  const forwarded = request?.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  return forwarded || INDEXABLE_HOST;
}

export function parseIdParam(params: PageParams): PageId | null {
  const value = params.id;
  const raw = Array.isArray(value) ? value.join('/') : value ?? '';
  const match = ID_PARAM.exec(raw);
  if (match === null) return null;
  const id = Number(match[1]);
  return id > 0 && id <= MAX_TITLE_ID ? {id, raw} : null;
}

export function signalOf(request: PageRequest): AbortSignal {
  return request?.signal ?? new AbortController().signal;
}

function requestUrl(request: PageRequest): URL | null {
  if (request === undefined) return null;
  try {
    return new URL(request.url);
  } catch {
    return null;
  }
}

export function requestSearch(request: PageRequest): string {
  return requestUrl(request)?.search ?? '';
}

export function requestPath(request: PageRequest): string {
  const url = requestUrl(request);
  return url === null ? '/' : `${url.pathname}${url.search}`;
}

export function loaderDataResponse(): Response {
  return Response.json(null, {headers: {'Cache-Control': 'no-store'}});
}

export function redirectResponse(location: string): Response {
  return new Response(null, {status: 301, headers: {'Location': location, 'Cache-Control': REDIRECT_CACHE_CONTROL}});
}

export function notFoundResponse(kind: PageKind, request?: PageRequest): Response {
  return new Response(notFoundHtml(kind, requestPath(request)), {status: 404, headers: notFoundHeaders()});
}

export function unavailableResponse(request: PageRequest): Response {
  return new Response(unavailableHtml(requestPath(request)), {status: 503, headers: unavailableHeaders()});
}

export async function loadForDocument<T>(request: PageRequest, load: () => Promise<T | null>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    if (error.failure === 'not_found') return null;
    throw unavailableResponse(request);
  }
}
