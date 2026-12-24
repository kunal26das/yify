import {createCatalogHandler} from '@/server/catalog/handler';
import {createCatalogRepositories} from '@/server/catalog/repositories';
import {createSubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {upstreamFetch} from './upstream';

export const handleSubscriberCatalogRequest = createCatalogHandler(
  (signal, onResponse) => createCatalogRepositories(undefined, {signal, onResponse, fetch: upstreamFetch()}),
  {subscriber: {authorize: createSubscriberAuthorizer()}},
);
