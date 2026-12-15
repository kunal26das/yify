import {APP_NAME} from '@/core/config/app';
import {legacyCatalogMode} from '@/server/env';
import {createAdmission} from '@/server/http/admission';
import {clock} from '@/server/http/clock';
import {assertActive, DeadlineError, startDeadline} from '@/server/http/deadline';
import type {CachedSource} from '@/server/http/lastGood';
import {logLine} from '@/server/http/log';
import {reportServerEvent} from '@/server/http/report';
import type {FetchBudget} from '@/server/http/upstream';
import {createFetchBudget, isUpstreamError} from '@/server/http/upstream';
import {LEGACY_TTL, legacyGet} from '@/server/legacy/yts/client';
import {YtsRejectedError} from '@/server/legacy/yts/dto';
import type {CatalogRequest} from './parameters';
import {parseCatalogRequest, upstreamListParams} from './parameters';
import {EPISODES_RESPONSE, projectMovieDetails, projectMovieList, projectParentalGuides, projectSuggestions, SHOWS_RESPONSE} from './projections';

export const CATALOG_DEADLINE_MS = 12_000;
export const GONE_MESSAGE = `This version of ${APP_NAME} is no longer supported. Update the app from Google Play.`;

export const LEGACY_CACHE = {
  list: 'public, max-age=60, s-maxage=300, stale-while-revalidate=600, stale-if-error=604800',
  search: 'public, max-age=60, s-maxage=60, stale-if-error=86400',
  details: 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800',
  empty: 'public, max-age=3600, s-maxage=86400',
  lastGood: 'public, max-age=60, s-maxage=60',
  gone: 'public, max-age=3600, s-maxage=86400',
} as const;

type UpstreamOperation = Extract<CatalogRequest, {operation: 'movies' | 'movie' | 'suggestions' | 'parental-guides'}>;

interface Executed {
  body: unknown;
  source: CachedSource;
}

class CatalogError extends Error {
  readonly status: number;
  readonly retryAfter: number | null;

  constructor(status: number, message: string, retryAfter: number | null = null) {
    super(message);
    this.name = 'CatalogError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function baseHeaders(): Headers {
  return new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'X-Yify-Legacy': '1',
    'Allow': 'GET, OPTIONS',
  });
}

function respond(headers: Headers, body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {status, headers});
}

function successPolicy(request: CatalogRequest, source: CachedSource): string {
  if (source === 'last-good') return LEGACY_CACHE.lastGood;
  if (request.operation === 'movies') return request.params.query ? LEGACY_CACHE.search : LEGACY_CACHE.list;
  if (request.operation === 'shows' || request.operation === 'episodes') return LEGACY_CACHE.empty;
  return LEGACY_CACHE.details;
}

async function execute(request: UpstreamOperation, signal: AbortSignal, budget: FetchBudget): Promise<Executed> {
  switch (request.operation) {
    case 'movies': {
      const result = await legacyGet('list_movies.json', upstreamListParams(request.params), LEGACY_TTL.list, signal, budget);
      return {body: projectMovieList(result.value.data, request.params), source: result.source};
    }
    case 'movie': {
      const result = await legacyGet('movie_details.json', {movie_id: String(request.id), with_images: 'true', with_cast: 'true'},
        LEGACY_TTL.details, signal, budget);
      return {body: projectMovieDetails(result.value.data.movie, {version: request.version}), source: result.source};
    }
    case 'suggestions': {
      const result = await legacyGet('movie_suggestions.json', {movie_id: String(request.id)}, LEGACY_TTL.details, signal, budget);
      return {body: projectSuggestions(result.value.data), source: result.source};
    }
    case 'parental-guides': {
      const result = await legacyGet('movie_parental_guides.json', {movie_id: String(request.id)}, LEGACY_TTL.details, signal, budget);
      return {body: projectParentalGuides(result.value.data.parental_guides), source: result.source};
    }
  }
}

function failure(error: unknown, operation: string): CatalogError {
  if (error instanceof DeadlineError || isUpstreamError(error, 'timeout')) return new CatalogError(504, 'Catalog request timed out', 10);
  if (operation === 'movie' && isUpstreamError(error, 'not_found')) return new CatalogError(404, 'This movie is no longer available in the catalog.');
  if (isUpstreamError(error) || error instanceof YtsRejectedError) return new CatalogError(502, 'Catalog is temporarily unavailable', 30);
  return new CatalogError(500, 'Catalog is temporarily unavailable', 30);
}

function preflight(request: Request, headers: Headers): Response {
  const method = request.headers.get('Access-Control-Request-Method');
  const requested = request.headers.get('Access-Control-Request-Headers');
  if (method && method !== 'GET') return respond(headers, {error: 'Method is not allowed'}, 405);
  if (requested?.split(',').some((header) => !['accept', 'content-type'].includes(header.trim().toLowerCase()))) {
    return respond(headers, {error: 'Headers are not allowed'}, 400);
  }
  headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Accept, Content-Type');
  headers.set('Access-Control-Max-Age', '600');
  return new Response(null, {status: 204, headers});
}

export async function handleCatalogRequest(request: Request, operation: string): Promise<Response> {
  const started = clock().now();
  const headers = baseHeaders();
  const budget = createFetchBudget();
  let source: CachedSource | null = null;
  const finish = async (response: Response, internal: boolean = false): Promise<Response> => {
    const colo = request.headers.get('eas-colo');
    if (internal) await reportServerEvent('internal', {route: 'catalog', colo, forwardedHost: request.headers.get('x-forwarded-host')});
    logLine({t: 'api', route: 'catalog', operation: operation.slice(0, 40), status: response.status, ms: clock().now() - started, source, colo,
      upstream: budget.calls});
    return response;
  };
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (method !== 'GET' && method !== 'OPTIONS') return finish(respond(headers, {error: 'Method is not allowed'}, 405));
  if (legacyCatalogMode() === 'gone' && method === 'GET') {
    headers.set('Cache-Control', LEGACY_CACHE.gone);
    return finish(respond(headers, {error: GONE_MESSAGE}, 410));
  }
  let parsed: CatalogRequest;
  try {
    const url = new URL(request.url);
    if (url.search.length > 2048) throw new RangeError('query');
    parsed = parseCatalogRequest(operation, url.searchParams);
  } catch {
    return finish(respond(headers, {error: 'Invalid catalog request'}, 400));
  }
  if (method === 'OPTIONS') return finish(preflight(request, headers));
  if (parsed.operation === 'anime' || parsed.operation === 'access') {
    return finish(respond(headers, {error: 'An active subscription is required'}, 403));
  }
  if (parsed.operation === 'shows' || parsed.operation === 'episodes') {
    headers.set('Cache-Control', LEGACY_CACHE.empty);
    return finish(respond(headers, parsed.operation === 'shows' ? SHOWS_RESPONSE : EPISODES_RESPONSE, 200));
  }
  const upstream: UpstreamOperation = parsed;
  const permit = createAdmission().acquire(request, 'json', 1);
  if (!permit.allowed) {
    headers.set('Retry-After', String(permit.retryAfter));
    return finish(respond(headers, {error: 'Too many catalog requests. Please try again shortly.'}, 429));
  }
  const deadline = startDeadline(CATALOG_DEADLINE_MS, request.signal);
  const work = (async () => {
    try {
      assertActive(deadline.signal);
      return await execute(upstream, deadline.signal, budget);
    } finally {
      permit.release();
    }
  })();
  work.catch(() => undefined);
  try {
    const result = await Promise.race([work, deadline.expired]);
    source = result.source;
    headers.set('Cache-Control', successPolicy(upstream, result.source));
    return await finish(respond(headers, result.body, 200));
  } catch (error) {
    const mapped = failure(deadline.isExpired() ? new DeadlineError() : error, upstream.operation);
    if (mapped.retryAfter !== null) headers.set('Retry-After', String(mapped.retryAfter));
    if (mapped.status === 500) logLine({t: 'api', route: 'catalog', alert: 'internal', error: error instanceof Error ? error.name : 'unknown'});
    return await finish(respond(headers, {error: mapped.message}, mapped.status), mapped.status === 500);
  } finally {
    deadline.dispose();
  }
}
