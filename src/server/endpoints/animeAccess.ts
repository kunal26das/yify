import type {AnimeAccessResponse} from '@/core/domain/api';
import type {SubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {createSubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {SubscriberAccessError} from '@/server/catalog/subscribers/errors';
import {AccessError} from '@/server/http/access';
import {queryParams} from '@/server/http/params';
import type {ApiContext, ApiHandler} from '@/server/http/respond';
import {KB, withApi} from '@/server/http/respond';
import {recordUpstream} from '@/server/http/upstream';

export async function authorizeSubscriber(authorize: SubscriberAuthorizer, {request, signal, budget}: ApiContext): Promise<void> {
  try {
    await authorize(request, signal, (call) => recordUpstream(budget, call));
  } catch (error) {
    if (error instanceof SubscriberAccessError) throw new AccessError(error.status);
    throw error;
  }
}

export function createAnimeAccessRoute(authorize: SubscriberAuthorizer = createSubscriberAuthorizer()): ApiHandler {
  return withApi('anime-access', {deadlineMs: 15_000, maxBytes: KB, visibility: 'private'}, async (context) => {
    queryParams(context.url, []);
    await authorizeSubscriber(authorize, context);
    const body: AnimeAccessResponse = {v: 2, allowed: true};
    return {body, policy: 'private'};
  });
}

export const animeAccessRoute = createAnimeAccessRoute();
