import type {AnimeAccessResponse} from '@/core/domain/api';
import type {AnimeCategory} from '@/core/domain/catalog';
import {upstreamFetch} from '@/server/catalog/routes/upstream';
import type {SubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {createSubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {SubscriberAccessError} from '@/server/catalog/subscribers/errors';
import {AccessError} from '@/server/http/access';
import {invalidRequest, queryParams} from '@/server/http/params';
import type {ApiContext, ApiHandler} from '@/server/http/respond';
import {KB, withApi} from '@/server/http/respond';
import type {ListAnimeParams} from '@/server/sources/types/anime';
import {loadAnime} from '@/server/v2catalog/anime';

export const ANIME_CATEGORIES: readonly AnimeCategory[] = ['english', 'non-english', 'raw', 'music-video'];
export const MAX_ANIME_QUERY = 200;

const CONTROL = /[\u0000-\u001f\u007f]/;

export interface AnimeRouteOptions {
  authorize?: SubscriberAuthorizer;
  fetch?: () => typeof fetch | undefined;
}

function isAnimeCategory(value: string): value is AnimeCategory {
  return (ANIME_CATEGORIES as readonly string[]).includes(value);
}

export function animeParams(url: URL): ListAnimeParams {
  const {category, query} = queryParams(url, ['category', 'query']);
  if (category !== undefined && !isAnimeCategory(category)) throw invalidRequest('category must be english, non-english, raw or music-video.');
  if (query !== undefined && (query.length > MAX_ANIME_QUERY || CONTROL.test(query))) {
    throw invalidRequest(`query must be at most ${MAX_ANIME_QUERY} characters without control characters.`);
  }
  const params: ListAnimeParams = {};
  if (category !== undefined) params.category = category;
  const trimmed = query?.trim();
  if (trimmed) params.query = trimmed;
  return params;
}

async function authorized(authorize: SubscriberAuthorizer, {request, signal}: ApiContext): Promise<void> {
  try {
    await authorize(request, signal);
  } catch (error) {
    if (error instanceof SubscriberAccessError) throw new AccessError(error.status);
    throw error;
  }
}

export function createAnimeRoutes(options: AnimeRouteOptions = {}): {list: ApiHandler; access: ApiHandler} {
  const authorize = options.authorize ?? createSubscriberAuthorizer();
  const stableFetch = options.fetch ?? upstreamFetch;
  const list = withApi('anime', {deadlineMs: 25_000, maxBytes: 80 * KB, visibility: 'private'}, async (context) => {
    const params = animeParams(context.url);
    await authorized(authorize, context);
    const loaded = await loadAnime(params, {signal: context.signal, budget: context.budget, fetch: stableFetch()});
    return {body: loaded.body, policy: 'private'};
  });
  const access = withApi('anime-access', {deadlineMs: 15_000, maxBytes: KB, visibility: 'private'}, async (context) => {
    queryParams(context.url, []);
    await authorized(authorize, context);
    const body: AnimeAccessResponse = {v: 2, allowed: true};
    return {body, policy: 'private'};
  });
  return {list, access};
}

const routes = createAnimeRoutes();

export const animeRoute = routes.list;
export const animeAccessRoute = routes.access;
