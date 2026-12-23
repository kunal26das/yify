import type {Metadata} from 'expo-router/server';
import type {MovieTitle, ShowDetails} from '@/core/domain/catalog';
import {fixturesEnabled} from '@/server/env';
import {fixtureMovie, fixtureShow} from '@/server/fixtures/catalog';
import {timer} from '@/server/http/clock';
import {createFetchBudget, isUpstreamError} from '@/server/http/upstream';
import {loadMovieTitle} from '@/server/v2catalog/movies';
import {loadShow} from '@/server/v2catalog/shows';
import {movieJsonLd} from './jsonLd';
import {canonicalMoviePath, moviePageMetadata, showPageMetadata} from './metadata';
import type {PageParams, PageRequest} from './page';
import {
  isLoaderDataRequest,
  loadForDocument,
  loaderDataResponse,
  notFoundResponse,
  parseIdParam,
  redirectResponse,
  requestSearch,
  signalOf,
} from './page';

export const SHOW_METADATA_MS = 3000;

export interface MoviePageData {
  title: MovieTitle;
  jsonLd: string;
}

async function loadMovie(id: number, signal: AbortSignal): Promise<MovieTitle | null> {
  if (fixturesEnabled()) return fixtureMovie(id)?.title ?? null;
  return (await loadMovieTitle(id, {signal, budget: createFetchBudget()})).body.title;
}

export async function movieDocument(request: PageRequest, params: PageParams): Promise<MovieTitle> {
  const parsed = parseIdParam(params);
  if (parsed === null) throw notFoundResponse('movie', request);
  const signal = signalOf(request);
  const title = await loadForDocument(request, () => loadMovie(parsed.id, signal));
  if (title === null) throw notFoundResponse('movie', request);
  const canonical = canonicalMoviePath(title);
  if (`/title/movie/${parsed.raw}` !== canonical) throw redirectResponse(`${canonical}${requestSearch(request)}`);
  return title;
}

export async function movieLoader(request: PageRequest, params: PageParams): Promise<MoviePageData | Response> {
  if (isLoaderDataRequest(request)) return loaderDataResponse();
  const title = await movieDocument(request, params);
  return {title, jsonLd: movieJsonLd(title)};
}

export async function movieMetadata(request: PageRequest, params: PageParams): Promise<Metadata> {
  return moviePageMetadata(await movieDocument(request, params));
}

type ShowLookup = ShowDetails | 'missing' | null;

async function showWithin(id: number, signal: AbortSignal): Promise<ShowLookup> {
  if (fixturesEnabled()) return fixtureShow(id)?.show ?? 'missing';
  const deadline = timer(SHOW_METADATA_MS);
  try {
    return (await loadShow(id, {signal: AbortSignal.any([signal, deadline.signal]), budget: createFetchBudget()})).body.show;
  } catch (error) {
    return isUpstreamError(error, 'not_found') ? 'missing' : null;
  } finally {
    deadline.cancel();
  }
}

export async function showMetadata(request: PageRequest, params: PageParams): Promise<Metadata> {
  const parsed = parseIdParam(params);
  if (parsed === null) throw notFoundResponse('show', request);
  const show = await showWithin(parsed.id, signalOf(request));
  if (show === 'missing') throw notFoundResponse('show', request);
  return showPageMetadata(parsed.id, show);
}
