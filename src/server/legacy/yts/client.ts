import {legacyApiBaseOverride} from '@/server/env';
import {clock} from '@/server/http/clock';
import {fetchJson} from '@/server/http/fetchJson';
import type {Cached} from '@/server/http/lastGood';
import {cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {parseRetryAfter, UpstreamError} from '@/server/http/upstream';
import type {YtsEndpoint, YtsEnvelope} from './dto';
import {parseYtsResponse, YtsMovieNotFoundError, YtsRejectedError} from './dto';

export const LEGACY_API_BASE_URL = 'https://movies-api.accel.li/api/v2';
export const LEGACY_TIMEOUT_MS = 10_000;

const MINUTE = 60_000;

export const LEGACY_TTL = {
  list: MINUTE,
  details: 10 * MINUTE,
  lookup: 30 * 24 * 60 * MINUTE,
  probe: MINUTE,
} as const;

export function legacyApiBaseUrl(): string {
  return legacyApiBaseOverride() ?? LEGACY_API_BASE_URL;
}

export function classifyLegacy(response: Response): UpstreamError {
  if (response.status === 429) return new UpstreamError('rate_limited', 429, parseRetryAfter(response.headers.get('retry-after'), 30, clock().now()));
  if (response.status >= 500) return new UpstreamError('unavailable', response.status, null);
  return new UpstreamError('invalid', response.status, null);
}

export function legacyQuery(params: Readonly<Record<string, string>>): string {
  return new URLSearchParams(params).toString();
}

export async function legacyFetch(endpoint: YtsEndpoint, params: Readonly<Record<string, string>>, signal: AbortSignal,
  budget?: FetchBudget): Promise<{envelope: YtsEnvelope; bytes: number}> {
  const query = legacyQuery(params);
  const {body, bytes} = await fetchJson({
    url: `${legacyApiBaseUrl()}/${endpoint}${query ? `?${query}` : ''}`,
    host: 'legacy',
    timeoutMs: LEGACY_TIMEOUT_MS,
    signal,
    budget,
    classify: classifyLegacy,
  });
  return {envelope: parsed(body, endpoint), bytes};
}

export function legacyGet(endpoint: YtsEndpoint, params: Readonly<Record<string, string>>, ttlMs: number,
  signal: AbortSignal, budget?: FetchBudget): Promise<Cached<YtsEnvelope>> {
  const query = legacyQuery(params);
  return cached(`legacy:${endpoint}${query ? `?${query}` : ''}`, ttlMs, async (loadSignal) => {
    const {envelope, bytes} = await legacyFetch(endpoint, params, loadSignal, budget);
    return {value: envelope, bytes};
  }, signal);
}

function parsed(body: unknown, endpoint: YtsEndpoint): YtsEnvelope {
  try {
    return parseYtsResponse(body, endpoint);
  } catch (error) {
    if (error instanceof YtsMovieNotFoundError) throw new UpstreamError('not_found', 200, null);
    if (error instanceof YtsRejectedError) throw error;
    throw new UpstreamError('invalid', 200, null);
  }
}
