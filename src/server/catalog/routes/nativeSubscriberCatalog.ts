import {createCatalogHandler} from '@/server/catalog/handler';
import {createCatalogRepositories} from '@/server/catalog/repositories';
import {createSubscriberAuthorizer} from '@/server/catalog/subscribers/authorizer';
import {upstreamFetch} from './upstream';

export const handleNativeSubscriberCatalogRequest = createCatalogHandler(
  (signal) => createCatalogRepositories(undefined, {signal, fetch: upstreamFetch()}),
  {subscriber: {authorize: createSubscriberAuthorizer()}, nativeMetadataOnly: true},
);
