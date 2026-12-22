import {catalogEnvironment} from '@/server/env';
import type {CatalogEnvironment} from '@/server/env';
import {EZTV_BASE_URL, EztvApiDataSource} from '@/server/sources/eztv/dataSource';
import {EztvShowRepository} from '@/server/sources/eztv/showRepository';
import {DEFAULT_BASE_URL, YtsApiDataSource} from '@/server/sources/yts/dataSource';
import {YtsMovieRepository} from '@/server/sources/yts/movieRepository';
import {createCatalogFetch, withCatalogSignal} from './cancellation';

export interface CatalogRepositoryOptions {
  signal?: AbortSignal;
  fetch?: typeof fetch;
  onResponse?: (body: unknown) => void;
}

export function catalogUpstreamUrl(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const expected = new URL(fallback);
  const supplied = new URL(value);
  if (supplied.protocol !== 'https:' || supplied.hostname !== expected.hostname || supplied.port
    || supplied.username || supplied.password || supplied.search || supplied.hash
    || supplied.pathname.replace(/\/+$/, '') !== expected.pathname) {
    throw new Error('Invalid catalog server configuration');
  }
  return supplied.href.replace(/\/+$/, '');
}

function capture(options: CatalogRepositoryOptions) {
  return async <T>(work: () => Promise<T>): Promise<T> => {
    const body = await withCatalogSignal(options.signal, work);
    options.onResponse?.(body);
    return body;
  };
}

export function createMovieRepository(
  environment: CatalogEnvironment = catalogEnvironment(),
  options: CatalogRepositoryOptions = {},
): YtsMovieRepository {
  const moviesUrl = catalogUpstreamUrl(environment.YIFY_CATALOG_YTS_BASE_URL, DEFAULT_BASE_URL);
  const movies = new YtsApiDataSource(() => moviesUrl, undefined, {fetch: createCatalogFetch(options.signal, options.fetch)});
  const run = capture(options);
  return new YtsMovieRepository({
    listMovies: (params) => run(() => movies.listMovies(params)),
    getMovieDetails: (params) => run(() => movies.getMovieDetails(params)),
    getMovieSuggestions: (id) => run(() => movies.getMovieSuggestions(id)),
    getMovieParentalGuides: (id) => run(() => movies.getMovieParentalGuides(id)),
  });
}

export function createShowRepository(
  environment: CatalogEnvironment = catalogEnvironment(),
  options: CatalogRepositoryOptions = {},
): EztvShowRepository {
  const showsUrl = catalogUpstreamUrl(environment.YIFY_CATALOG_EZTV_BASE_URL, EZTV_BASE_URL);
  const shows = new EztvApiDataSource(() => showsUrl, undefined, createCatalogFetch(options.signal, options.fetch));
  const run = capture(options);
  return new EztvShowRepository({
    getTorrents: (params) => run(() => shows.getTorrents(params)),
  });
}
