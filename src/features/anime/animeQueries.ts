import {ApiError} from '@/core/api/errors';
import type {AnimeQuery} from '@/core/api/endpoints';
import {fetchAnime, fetchAnimeAccess} from '@/core/api/endpoints';
import type {AnimeResponse} from '@/core/domain/catalog';
import {retryDelay, shouldRetry} from '@/core/query/retry';

export type AnimeAccessStatus = 'checking' | 'allowed' | 'denied' | 'unavailable';
export type AnimeAccessAnswer = 'allowed' | 'denied';
export type TokenSource = () => Promise<string | null>;

export interface EntitlementContext {
  plus: string;
  active: boolean;
  productId: string | null;
  expiresAt: string | null;
  willRenew: boolean;
  billingIssue: boolean;
}

export const ANIME_ACCESS_STALE_MS = 5 * 60_000;
export const ANIME_RELEASES_STALE_MS = 2 * 60_000;
export const ANIME_GC_MS = 30 * 60_000;
export const ANIME_AUTO_RETRY_MAX_MS = 30_000;

export class AnimeSignedOutError extends Error {
  constructor() {
    super('signed out');
    this.name = 'AnimeSignedOutError';
  }
}

export const animeKeys = {
  all: () => ['v2', 'anime'] as const,
  access: (uid: string, context: EntitlementContext) => ['v2', 'anime', 'access', uid, context] as const,
  releases: (uid: string, request: AnimeQuery) => ['v2', 'anime', 'releases', uid, request.category ?? 'all', request.query] as const,
};

export function isAccessRefusal(error: unknown): boolean {
  if (error instanceof AnimeSignedOutError) return true;
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export function animeShouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.retryAfterMs === null || error.retryAfterMs > ANIME_AUTO_RETRY_MAX_MS)) return false;
  return shouldRetry(failureCount, error);
}

export const animeRetry = {retry: animeShouldRetry, retryDelay};

export async function checkAnimeAccess(getToken: TokenSource, signal?: AbortSignal): Promise<AnimeAccessAnswer> {
  const token = await getToken();
  if (token === null) return 'denied';
  try {
    await fetchAnimeAccess(token, signal);
    return 'allowed';
  } catch (error) {
    if (isAccessRefusal(error)) return 'denied';
    throw error;
  }
}

export async function loadAnimeReleases(getToken: TokenSource, request: AnimeQuery, signal?: AbortSignal): Promise<AnimeResponse> {
  const token = await getToken();
  if (token === null) throw new AnimeSignedOutError();
  return fetchAnime(request, token, signal);
}

export function animeAccessStatus(session: {ready: boolean; uid: string | null}, query: {data: AnimeAccessAnswer | undefined; isError: boolean}): AnimeAccessStatus {
  if (!session.ready) return 'checking';
  if (session.uid === null) return 'denied';
  if (query.data !== undefined) return query.data;
  return query.isError ? 'unavailable' : 'checking';
}
