import {catalogEnvironment} from '@/server/env';
import type {CatalogEnvironment} from '@/server/env';
import {clock} from '@/server/http/clock';
import type {Cached, CachedSource} from '@/server/http/lastGood';
import {cached} from '@/server/http/lastGood';
import type {FetchBudget, UpstreamHost} from '@/server/http/upstream';
import {budgetSpent, hasBudget, recordUpstream, spend, UpstreamError} from '@/server/http/upstream';
import {eztvHostLabel} from '@/server/sources/eztv/dataSource';
import {HttpResponseError, InvalidResponseError, MovieNotFoundError, RequestTimeoutError} from '@/server/sources/http/jsonRequest';
import {acquireUpstream} from '@/server/tmdb/limiter';

export const LIST_TTL_MS = 300_000;
export const SCAN_TTL_MS = 300_000;
export const DETAIL_TTL_MS = 600_000;
export const SEARCH_TTL_MS = 60_000;
export const MAPPING_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface CatalogContext {
  signal: AbortSignal;
  budget?: FetchBudget;
  fetch?: typeof fetch;
  environment?: CatalogEnvironment;
}

export interface CatalogResult<T> {
  body: T;
  source: CachedSource;
}

export interface CatalogSource {
  signal: AbortSignal;
  fetch: typeof fetch;
  environment: CatalogEnvironment;
}

export type UpstreamSlots = 'load' | 'request';

export function catalogFailure(error: unknown): unknown {
  if (error instanceof UpstreamError) return error;
  if (error instanceof Error && error.name === 'AbortError') return error;
  if (error instanceof MovieNotFoundError) return new UpstreamError('not_found', 200, null);
  if (error instanceof RequestTimeoutError) return new UpstreamError('timeout', null, null);
  if (error instanceof InvalidResponseError) return new UpstreamError(error.code === 'upstream_rejected' ? 'unavailable' : 'invalid', 200, null);
  if (error instanceof HttpResponseError) {
    if (error.status === 404) return new UpstreamError('not_found', 404, null);
    if (error.status === 429) return new UpstreamError('rate_limited', 429, null);
    return new UpstreamError('unavailable', error.status, null);
  }
  return new UpstreamError('unavailable', null, null);
}

interface Spending {
  exhausted: boolean;
}

function upstreamLabel(host: UpstreamHost, input: RequestInfo | URL): UpstreamHost {
  if (host !== 'shows') return host;
  return eztvHostLabel(input instanceof Request ? input.url : input instanceof URL ? input.href : input);
}

function countedFetch(context: CatalogContext, host: UpstreamHost, spending: Spending): typeof fetch {
  const base = context.fetch;
  return async (input, init) => {
    try {
      spend(context.budget);
    } catch (error) {
      spending.exhausted = true;
      throw error;
    }
    const label = upstreamLabel(host, input);
    const started = clock().now();
    let status: number | null = null;
    try {
      const response = await (base ? base(input, init) : fetch(input, init));
      status = response.status;
      return response;
    } finally {
      recordUpstream(context.budget, {host: label, status, ms: clock().now() - started});
    }
  };
}

const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

function slottedFetch(base: typeof fetch, signal: AbortSignal): typeof fetch {
  return async (input, init) => {
    const release = await acquireUpstream(init?.signal ?? signal);
    try {
      const response = await base(input, init);
      const body = NULL_BODY_STATUSES.has(response.status) ? null : await response.arrayBuffer();
      return new Response(body, {status: response.status, statusText: response.statusText, headers: response.headers});
    } finally {
      release();
    }
  };
}

function approximateBytes(value: unknown): number {
  return JSON.stringify(value)?.length ?? 0;
}

export function catalogCached<T>(key: string, ttlMs: number, host: UpstreamHost, context: CatalogContext,
  load: (source: CatalogSource) => Promise<T>, slots: UpstreamSlots = 'load'): Promise<Cached<T>> {
  return cached(key, ttlMs, async (loadSignal) => {
    if (!hasBudget(context.budget)) throw budgetSpent();
    const release = slots === 'load' ? await acquireUpstream(loadSignal) : () => undefined;
    const spending: Spending = {exhausted: false};
    const counted = countedFetch(context, host, spending);
    try {
      const value = await load({
        signal: loadSignal,
        fetch: slots === 'load' ? counted : slottedFetch(counted, loadSignal),
        environment: context.environment ?? catalogEnvironment(),
      });
      return {value, bytes: approximateBytes(value)};
    } catch (error) {
      throw spending.exhausted ? budgetSpent() : catalogFailure(error);
    } finally {
      release();
    }
  }, context.signal);
}
