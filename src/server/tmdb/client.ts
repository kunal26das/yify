import {tmdbApiBaseUrl, tmdbApiKey} from '@/server/env';
import {clock} from '@/server/http/clock';
import {fetchJson} from '@/server/http/fetchJson';
import type {Cached} from '@/server/http/lastGood';
import {cached} from '@/server/http/lastGood';
import {logLine} from '@/server/http/log';
import type {FetchBudget} from '@/server/http/upstream';
import {budgetSpent, hasBudget, isUpstreamError, markAuthFailure, parseRetryAfter, UpstreamError} from '@/server/http/upstream';
import {decodeConfiguration} from './dto';
import {acquireUpstream} from './limiter';

export type {FetchBudget, UpstreamFailure} from '@/server/http/upstream';
export {createFetchBudget, FETCH_BUDGET, UpstreamError} from '@/server/http/upstream';

export const TMDB_ATTEMPT_TIMEOUT_MS = 8000;
export const PROBE_TIMEOUT_MS = 3000;
export const TMDB_LANGUAGE = 'en-US';

export type TmdbQuery = Readonly<Record<string, string>>;

export function tmdbParams(path: string, query: TmdbQuery): Record<string, string> {
  const params: Record<string, string> = {language: TMDB_LANGUAGE, ...query};
  if (/^\/(?:discover|search)\//.test(path)) params.include_adult = 'false';
  return params;
}

export function encodeQuery(params: TmdbQuery): string {
  return Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&');
}

export function tmdbCacheKey(path: string, query: TmdbQuery): string {
  return `tmdb:${path}?${encodeQuery(tmdbParams(path, query))}`;
}

function bearer(credential: string): boolean {
  return credential.startsWith('eyJ');
}

export function tmdbRequestUrl(path: string, query: TmdbQuery, credential: string): string {
  const parts = [encodeQuery(tmdbParams(path, query))];
  if (!bearer(credential)) parts.push(`api_key=${encodeURIComponent(credential)}`);
  const search = parts.filter(Boolean).join('&');
  return `${tmdbApiBaseUrl()}${path}${search ? `?${search}` : ''}`;
}

export function tmdbHeaders(credential: string): Record<string, string> {
  return bearer(credential) ? {Authorization: `Bearer ${credential}`} : {};
}

export function classifyTmdb(response: Response): UpstreamError {
  const {status} = response;
  if (status === 404) return new UpstreamError('not_found', 404, null);
  if (status === 401) return new UpstreamError('auth', 401, null);
  if (status === 429) return new UpstreamError('rate_limited', 429, parseRetryAfter(response.headers.get('retry-after'), 10, clock().now()));
  if (status >= 500) return new UpstreamError('unavailable', status, null);
  return new UpstreamError('invalid', status, null);
}

export function rejectedBody(body: unknown): UpstreamError | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  if (Reflect.get(body, 'success') !== false) return null;
  const code = Reflect.get(body, 'status_code');
  if (code === 34) return new UpstreamError('not_found', 200, null);
  if (code === 25) return new UpstreamError('rate_limited', 200, 10);
  return new UpstreamError('invalid', 200, null);
}

export function reportAuthFailure(budget: FetchBudget | undefined): void {
  markAuthFailure(budget);
  logLine({t: 'api', alert: 'tmdb_auth'});
}

export function tmdbGet<T>(path: string, query: TmdbQuery, ttlMs: number, decode: (body: unknown) => T,
  signal: AbortSignal, budget?: FetchBudget): Promise<Cached<T>> {
  return cached(tmdbCacheKey(path, query), ttlMs, async (loadSignal) => {
    const credential = tmdbApiKey();
    if (credential === null) {
      reportAuthFailure(budget);
      throw new UpstreamError('auth', null, null);
    }
    if (!hasBudget(budget)) throw budgetSpent();
    const release = await acquireUpstream(loadSignal);
    try {
      const {body, bytes} = await fetchJson({
        url: tmdbRequestUrl(path, query, credential),
        host: 'tmdb',
        timeoutMs: TMDB_ATTEMPT_TIMEOUT_MS,
        signal: loadSignal,
        budget,
        headers: tmdbHeaders(credential),
        classify: classifyTmdb,
      });
      const rejected = rejectedBody(body);
      if (rejected !== null) throw rejected;
      let value: T;
      try {
        value = decode(body);
      } catch {
        throw new UpstreamError('invalid', 200, null);
      }
      return {value, bytes};
    } catch (error) {
      if (error instanceof UpstreamError && error.failure === 'auth') reportAuthFailure(budget);
      throw error;
    } finally {
      release();
    }
  }, signal);
}

export async function probeTmdb(signal: AbortSignal, budget?: FetchBudget): Promise<boolean> {
  const credential = tmdbApiKey();
  if (credential === null) {
    reportAuthFailure(budget);
    return false;
  }
  try {
    const release = await acquireUpstream(signal);
    try {
      const {body} = await fetchJson({
        url: tmdbRequestUrl('/configuration', {}, credential),
        host: 'tmdb',
        timeoutMs: PROBE_TIMEOUT_MS,
        signal,
        budget,
        headers: tmdbHeaders(credential),
        classify: classifyTmdb,
      });
      if (rejectedBody(body) !== null) return false;
      decodeConfiguration(body);
      return true;
    } finally {
      release();
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (isUpstreamError(error, 'auth')) reportAuthFailure(budget);
    return false;
  }
}
