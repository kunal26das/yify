import type {Metadata} from 'expo-router/server';
import type {MediaType} from '@/core/domain/keys';
import type {TitleDetails} from '@/core/domain/title';
import {getMovie, getTv} from '@/server/tmdb/titles';
import {titleJsonLd} from './jsonLd';
import {canonicalTitlePath, titlePageMetadata} from './metadata';
import type {PageParams, PageRequest} from './page';
import {
  isLoaderDataRequest,
  loadForDocument,
  loaderDataResponse,
  notFoundResponse,
  parseIdParam,
  publicHost,
  redirectResponse,
  requestSearch,
  signalOf,
} from './page';

export interface TitlePageData {
  title: TitleDetails;
  jsonLd: string;
}

export async function titleDocument(type: MediaType, request: PageRequest, params: PageParams): Promise<TitleDetails> {
  const parsed = parseIdParam(params);
  if (parsed === null) throw notFoundResponse('title');
  const signal = signalOf(request);
  const title = await loadForDocument<TitleDetails>(request, () => (type === 'movie' ? getMovie(parsed.id, null, signal) : getTv(parsed.id, null, signal)));
  if (title === null) throw notFoundResponse('title');
  const canonical = canonicalTitlePath(title);
  if (`/title/${type}/${parsed.raw}` !== canonical) throw redirectResponse(`${canonical}${requestSearch(request)}`);
  return title;
}

export async function titleLoader(type: MediaType, request: PageRequest, params: PageParams): Promise<TitlePageData | Response> {
  if (isLoaderDataRequest(request)) return loaderDataResponse();
  const title = await titleDocument(type, request, params);
  return {title, jsonLd: titleJsonLd(title)};
}

export async function titleMetadata(type: MediaType, request: PageRequest, params: PageParams): Promise<Metadata | null> {
  if (isLoaderDataRequest(request)) return null;
  return titlePageMetadata(await titleDocument(type, request, params), publicHost(request));
}
