import {createCatalogHandler} from '@/server/catalog/handler';
import {createCatalogRepositories} from '@/server/catalog/repositories';
import {upstreamFetch} from './upstream';

export const handleCatalogRequest = createCatalogHandler((signal) => createCatalogRepositories(undefined, {signal, fetch: upstreamFetch()}));
