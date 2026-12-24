import {SITE_ORIGIN} from '@/core/config/app';
import type {ApiErrorBody, ApiErrorCode} from '@/core/domain/api';
import type {AccessStatus} from './access';
import {AccessError} from './access';
import type {AdmissionPool} from './admission';
import {createAdmission} from './admission';
import type {CachePolicyName} from './cachePolicy';
import {CACHE_POLICIES, errorCacheControl} from './cachePolicy';
import {clock, timer} from './clock';
import {assertActive, DeadlineError, startDeadline} from './deadline';
import {logLine} from './log';
import {MAX_BODY_BYTES, readJsonBody, RequestError} from './params';
import {reportServerEvent} from './report';
import type {FetchBudget} from './upstream';
import {createFetchBudget, UpstreamError} from './upstream';

export type RouteName = 'home' | 'list' | 'search' | 'title' | 'releases' | 'season' | 'shows' | 'regions'
  | 'providers' | 'availability' | 'find' | 'find-batch' | 'facts' | 'geo' | 'health' | 'img' | 'anime' | 'anime-access';

export type Visibility = 'public' | 'private';

export type ResponseSource = 'upstream' | 'memory' | 'last-good' | 'fixture';

export interface ApiContext {
  request: Request;
  url: URL;
  params: Record<string, string>;
  signal: AbortSignal;
  budget: FetchBudget;
  publicHost: string;
  body: unknown;
}

export interface ApiResult {
  body: unknown;
  policy: CachePolicyName;
  status?: 200 | 404;
  source?: ResponseSource;
}

export interface BytesResult {
  body: ReadableStream<Uint8Array>;
  length: number | null;
  contentType: string;
  policy: CachePolicyName;
  source?: ResponseSource;
}

export interface ApiOptions {
  deadlineMs: number;
  maxBytes: number;
  cost?: (context: ApiContext) => number;
  pool?: AdmissionPool;
  visibility?: Visibility;
}

export type ApiHandler = (request: Request, params: Record<string, string>) => Promise<Response>;

export const KB = 1024;

const CLIENT_CLOSED_STATUS = 499;

const JSON_TYPE = 'application/json; charset=utf-8';

const CORS_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Retry-After',
};

const CORS_REQUEST_HEADERS = 'Accept, Content-Type, X-Yify-Client';
const PRIVATE_REQUEST_HEADERS = 'Accept, Authorization, Content-Type, X-Yify-Client';

const PRIVATE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': CACHE_POLICIES.private,
  'CDN-Cache-Control': 'no-store',
  'Vary': 'Authorization',
};

function visibilityHeaders(visibility: Visibility): Readonly<Record<string, string>> {
  return visibility === 'private' ? PRIVATE_HEADERS : {};
}

const ACCESS_FAILURES: Readonly<Record<AccessStatus, ApiFailure>> = {
  401: {status: 401, code: 'unauthorized', message: 'Sign in to continue.'},
  403: {status: 403, code: 'subscription_required', message: 'An active subscription is required.'},
  503: {status: 503, code: 'verification_unavailable', message: 'Subscription verification is temporarily unavailable.', retryAfterSeconds: 30},
};

export interface ApiFailure {
  status: number;
  code: ApiErrorCode;
  message: string;
  retryAfterSeconds?: number;
}

export class RateLimitedError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Too many requests.');
    this.name = 'RateLimitedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class OversizeError extends Error {
  readonly bytes: number;

  constructor(bytes: number) {
    super('The response is larger than the cap.');
    this.name = 'OversizeError';
    this.bytes = bytes;
  }
}

export {DeadlineError};

export function publicHost(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  return forwarded || new URL(SITE_ORIGIN).host;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function clampRetry(seconds: number | null | undefined, fallback: number, maximum = 60): number {
  const value = seconds ?? fallback;
  return Math.min(maximum, Math.max(1, Math.round(value)));
}

export function failureFor(error: unknown): ApiFailure {
  if (error instanceof DeadlineError) {
    return {status: 504, code: 'upstream_timeout', message: 'The request took too long.', retryAfterSeconds: 10};
  }
  if (error instanceof RequestError) return {status: error.status, code: error.code, message: error.message};
  if (error instanceof AccessError) return {...ACCESS_FAILURES[error.status]};
  if (error instanceof RateLimitedError) {
    return {status: 429, code: 'rate_limited', message: 'Too many requests.', retryAfterSeconds: clampRetry(error.retryAfterSeconds, 1)};
  }
  if (error instanceof UpstreamError) {
    switch (error.failure) {
      case 'not_found':
        return {status: 404, code: 'not_found', message: 'The resource was not found.'};
      case 'rate_limited':
        return {
          status: 503, code: 'upstream_rate_limited', message: 'The catalog is rate limited.',
          retryAfterSeconds: clampRetry(error.retryAfterSeconds, 10, error.uncappedRetryAfter ? Number.POSITIVE_INFINITY : 60),
        };
      case 'timeout':
        return {status: 504, code: 'upstream_timeout', message: 'The catalog took too long.', retryAfterSeconds: 10};
      default:
        return {status: 502, code: 'upstream_unavailable', message: 'The catalog is unavailable.', retryAfterSeconds: clampRetry(error.retryAfterSeconds, 30)};
    }
  }
  return {status: 500, code: 'internal', message: 'Unexpected server error.', retryAfterSeconds: 30};
}

export function errorResponse(failure: ApiFailure, visibility: Visibility = 'public'): Response {
  const body: ApiErrorBody = {error: {code: failure.code, message: failure.message}};
  const headers: Record<string, string> = {
    'Content-Type': JSON_TYPE,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': errorCacheControl(failure.status),
    ...CORS_HEADERS,
    ...visibilityHeaders(visibility),
  };
  if (failure.retryAfterSeconds !== undefined) {
    body.error.retryAfterSeconds = failure.retryAfterSeconds;
    headers['Retry-After'] = String(failure.retryAfterSeconds);
  }
  return new Response(JSON.stringify(body), {status: failure.status, headers});
}

function successHeaders(contentType: string, policy: CachePolicyName, source: ResponseSource, visibility: Visibility): Record<string, string> {
  return {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': CACHE_POLICIES[policy === 'private' || source !== 'last-good' ? policy : 'lastGood'],
    'X-Yify-Source': source,
    ...CORS_HEADERS,
    ...visibilityHeaders(visibility),
  };
}

interface Rendered {
  response: Response;
  source: ResponseSource;
}

function renderJson(result: ApiResult, options: ApiOptions): Rendered {
  const text = JSON.stringify(result.body);
  const bytes = byteLength(text);
  if (bytes > options.maxBytes) throw new OversizeError(bytes);
  const source = result.source ?? 'upstream';
  return {response: new Response(text, {status: result.status ?? 200, headers: successHeaders(JSON_TYPE, result.policy, source, options.visibility ?? 'public')}), source};
}

function renderBytes(result: BytesResult): Rendered {
  const source = result.source ?? 'upstream';
  const headers = successHeaders(result.contentType, result.policy, source, 'public');
  if (result.length !== null) headers['Content-Length'] = String(result.length);
  return {response: new Response(result.body, {status: 200, headers}), source};
}

export const BODY_READ_MS = 5_000;

async function bodyWithinDeadline(request: Request, signal: AbortSignal, release: () => void): Promise<unknown> {
  const bodyTimer = timer(BODY_READ_MS);
  const bodySignal = AbortSignal.any([signal, bodyTimer.signal]);
  bodySignal.addEventListener('abort', release, {once: true});
  try {
    return await readJsonBody(request, MAX_BODY_BYTES, bodySignal);
  } catch (error) {
    if (bodyTimer.signal.aborted && !signal.aborted) throw new DeadlineError();
    throw error;
  } finally {
    bodyTimer.cancel();
    bodySignal.removeEventListener('abort', release);
  }
}

async function admitted<T>(request: Request, context: ApiContext, options: ApiOptions, run: () => Promise<T>): Promise<T> {
  const admission = createAdmission();
  const pool = options.pool ?? 'json';
  const entry = admission.acquire(request, pool, 1);
  if (!entry.allowed) throw new RateLimitedError(entry.retryAfter);
  try {
    if (request.method === 'POST') context.body = await bodyWithinDeadline(request, context.signal, entry.release);
    const extra = Math.max(0, (options.cost?.(context) ?? 1) - 1);
    const rest = extra > 0 ? admission.acquire(request, pool, extra) : null;
    if (rest !== null && !rest.allowed) throw new RateLimitedError(rest.retryAfter);
    try {
      return await run();
    } finally {
      if (rest !== null && rest.allowed) rest.release();
    }
  } finally {
    entry.release();
  }
}

function loggedOutcome(response: Response, failure: ApiFailure | null, closedByCaller: boolean): {status: number; code?: ApiErrorCode} {
  if (failure === null) return {status: response.status};
  if (closedByCaller) return {status: CLIENT_CLOSED_STATUS};
  return {status: response.status, code: failure.code};
}

function serve<T>(route: RouteName, options: ApiOptions, handler: (context: ApiContext) => Promise<T>,
  render: (result: T) => Rendered): ApiHandler {
  return async (request, params) => {
    const started = clock().now();
    const budget = createFetchBudget();
    const deadline = startDeadline(options.deadlineMs, request.signal);
    const context: ApiContext = {
      request,
      url: new URL(request.url),
      params,
      signal: deadline.signal,
      budget,
      publicHost: publicHost(request),
      body: undefined,
    };
    let response: Response;
    let source: ResponseSource | null = null;
    let failure: ApiFailure | null = null;
    try {
      const work = admitted(request, context, options, async () => {
        assertActive(context.signal);
        return await handler(context);
      });
      work.catch(() => undefined);
      const rendered = render(await Promise.race([work, deadline.expired]));
      response = rendered.response;
      source = rendered.source;
    } catch (error) {
      failure = failureFor(deadline.isExpired() ? new DeadlineError() : error);
      if (error instanceof OversizeError) logLine({t: 'api', route, alert: 'oversize', bytes: error.bytes});
      else if (failure.code === 'internal') logLine({t: 'api', route, alert: 'internal', error: error instanceof Error ? error.name : 'unknown'});
      response = errorResponse(failure, options.visibility);
    } finally {
      deadline.dispose();
    }
    const colo = request.headers.get('eas-colo');
    const forwardedHost = request.headers.get('x-forwarded-host');
    const reports: Promise<boolean>[] = [];
    if (failure?.code === 'internal') reports.push(reportServerEvent('internal', {route, colo, forwardedHost}));
    if (budget.authFailed) reports.push(reportServerEvent('tmdb_auth', {route, colo, forwardedHost}));
    await Promise.all(reports);
    logLine({t: 'api', route, ...loggedOutcome(response, failure, deadline.closedByCaller()), ms: clock().now() - started, source, colo, upstream: budget.calls});
    return response;
  };
}

export function withApi(route: RouteName, options: ApiOptions, handler: (context: ApiContext) => Promise<ApiResult>): ApiHandler {
  return serve(route, options, handler, (result) => renderJson(result, options));
}

export function withBytes(route: RouteName, options: ApiOptions, handler: (context: ApiContext) => Promise<BytesResult>): ApiHandler {
  return serve(route, options, handler, renderBytes);
}

function allowed(allow: 'GET' | 'POST'): string {
  return allow === 'GET' ? 'GET, HEAD, OPTIONS' : 'POST, OPTIONS';
}

export function preflight(allow: 'GET' | 'POST', visibility: Visibility = 'public'): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Allow': allowed(allow),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': allowed(allow),
      'Access-Control-Allow-Headers': visibility === 'private' ? PRIVATE_REQUEST_HEADERS : CORS_REQUEST_HEADERS,
      'Access-Control-Max-Age': '600',
      ...visibilityHeaders(visibility),
    },
  });
}

export function methodNotAllowed(allow: 'GET' | 'POST', visibility: Visibility = 'public'): Response {
  const response = errorResponse({status: 405, code: 'method_not_allowed', message: 'The method is not allowed.'}, visibility);
  response.headers.set('Allow', allowed(allow));
  return response;
}
