import type {Diagnostics} from '@/server/sources/types/diagnostics';
import {NOOP_DIAGNOSTICS} from '@/server/sources/types/diagnostics';
import {InvalidResponseError, MovieNotFoundError, requestJson} from '@/server/sources/http/jsonRequest';
import type {
  YtsApiResponse,
  YtsListMoviesResponse,
  YtsMovieDetailsResponse,
  YtsMovieParentalGuidesResponse,
  YtsMovieSuggestionsResponse,
} from './dto';
import {YtsEndpoint} from './endpoint';
import type {YtsEndpointFile} from './endpoint';

export const DEFAULT_BASE_URL = 'https://movies-api.accel.li/api/v2';

const REQUEST_TIMEOUT_MS = 15000;

export interface ListMoviesApiParams {
  page: number;
  limit?: number;
  query?: string;
  quality?: string;
  minimum_rating?: number;
  genre?: string;
  sort_by?: string;
  order_by?: 'asc' | 'desc';
  with_rt_ratings?: boolean;
}

export interface MovieDetailsApiParams {
  movie_id?: number;
  imdb_id?: string;
  with_images?: boolean;
  with_cast?: boolean;
}

export interface YtsApi {
  listMovies(params: ListMoviesApiParams): Promise<YtsListMoviesResponse>;
  getMovieDetails(params: MovieDetailsApiParams): Promise<YtsMovieDetailsResponse>;
  getMovieSuggestions(movieId: number): Promise<YtsMovieSuggestionsResponse>;
  getMovieParentalGuides(movieId: number): Promise<YtsMovieParentalGuidesResponse>;
}

export interface YtsApiOptions {
  fetch?: typeof fetch;
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export function parseYtsResponse<T extends YtsApiResponse<unknown>>(body: unknown, endpoint: YtsEndpointFile): T {
  if (!record(body) || !['ok', 'error'].includes(String(body.status))) throw new InvalidResponseError('invalid_response', 'envelope');
  if (body.status === 'error') throw new InvalidResponseError('upstream_rejected');
  if (!record(body.data)) throw new InvalidResponseError('invalid_response', 'envelope');
  const data = body.data;
  if (endpoint === YtsEndpoint.ListMovies && (!Number.isSafeInteger(data.movie_count) || Number(data.movie_count) < 0
      || !Number.isSafeInteger(data.page_number) || Number(data.page_number) < 1
      || !Number.isSafeInteger(data.limit) || Number(data.limit) < 1)) throw new InvalidResponseError('invalid_response', 'pagination');
  if (endpoint === YtsEndpoint.MovieDetails) {
    if (!record(data.movie)) throw new InvalidResponseError('invalid_response', 'movie_identity');
    if (data.movie.id === 0 && data.movie.title === null) throw new MovieNotFoundError();
  }
  const movies = endpoint === YtsEndpoint.MovieDetails ? [data.movie] : data.movies;
  const missingSuggestions = endpoint === YtsEndpoint.MovieSuggestions && data.movie_count === 0
      && Array.isArray(movies) && movies.length === 1 && record(movies[0])
      && movies[0].id === 0 && movies[0].title === null;
  if (movies !== undefined && !missingSuggestions) {
    if (!Array.isArray(movies) || movies.some((movie) => !record(movie)
        || !Number.isSafeInteger(movie.id) || Number(movie.id) < 1 || typeof movie.title !== 'string')) {
      throw new InvalidResponseError('invalid_response', 'movie_identity');
    }
    if (movies.some((movie) => (movie.genres != null && !Array.isArray(movie.genres))
        || (movie.cast != null && !Array.isArray(movie.cast))
        || (movie.torrents != null && !Array.isArray(movie.torrents)))) {
      throw new InvalidResponseError('invalid_response', 'movie_collections');
    }
  }
  if (data.parental_guides !== undefined && (!Array.isArray(data.parental_guides)
      || data.parental_guides.some((guide) => !record(guide) || typeof guide.type !== 'string'
          || typeof guide.parental_guide_text !== 'string'))) throw new InvalidResponseError('invalid_response', 'parental_guides');
  return (missingSuggestions ? {...body, data: {...data, movies: []}} : body) as unknown as T;
}

export class YtsApiDataSource implements YtsApi {
  private readonly resolveBaseUrl: () => string;
  private readonly diagnostics: Diagnostics;
  private readonly options: YtsApiOptions;

  constructor(resolveBaseUrl: () => string = () => DEFAULT_BASE_URL, diagnostics: Diagnostics = NOOP_DIAGNOSTICS, options: YtsApiOptions = {}) {
    this.resolveBaseUrl = resolveBaseUrl;
    this.diagnostics = diagnostics;
    this.options = options;
  }

  async listMovies(params: ListMoviesApiParams): Promise<YtsListMoviesResponse> {
    const searchParams = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit ?? 20),
    });
    if (params.query?.trim()) searchParams.set('query_term', params.query.trim());
    if (params.quality) searchParams.set('quality', params.quality);
    if (params.minimum_rating != null && params.minimum_rating > 0) searchParams.set('minimum_rating', String(params.minimum_rating));
    if (params.genre?.trim()) searchParams.set('genre', params.genre.trim());
    if (params.sort_by) searchParams.set('sort_by', params.sort_by);
    if (params.order_by) searchParams.set('order_by', params.order_by);
    if (params.with_rt_ratings) searchParams.set('with_rt_ratings', 'true');
    return this.request<YtsListMoviesResponse>(YtsEndpoint.ListMovies, searchParams);
  }

  async getMovieDetails(params: MovieDetailsApiParams): Promise<YtsMovieDetailsResponse> {
    const searchParams = new URLSearchParams();
    if (params.movie_id != null) searchParams.set('movie_id', String(params.movie_id));
    if (params.imdb_id?.trim()) searchParams.set('imdb_id', params.imdb_id.trim());
    if (params.with_images) searchParams.set('with_images', 'true');
    if (params.with_cast) searchParams.set('with_cast', 'true');
    return this.request<YtsMovieDetailsResponse>(YtsEndpoint.MovieDetails, searchParams);
  }

  async getMovieSuggestions(movieId: number): Promise<YtsMovieSuggestionsResponse> {
    return this.request<YtsMovieSuggestionsResponse>(YtsEndpoint.MovieSuggestions, new URLSearchParams({movie_id: String(movieId)}));
  }

  async getMovieParentalGuides(movieId: number): Promise<YtsMovieParentalGuidesResponse> {
    return this.request<YtsMovieParentalGuidesResponse>(YtsEndpoint.MovieParentalGuides, new URLSearchParams({movie_id: String(movieId)}));
  }

  private request<T extends YtsApiResponse<unknown>>(endpoint: YtsEndpointFile, searchParams: URLSearchParams): Promise<T> {
    const query = searchParams.toString();
    const suffix = query ? `?${query}` : '';
    const baseUrl = this.resolveBaseUrl().replace(/\/+$/, '');
    return requestJson(`${baseUrl}/${endpoint}${suffix}`, {
      diagnostics: this.diagnostics,
      operation: `api.yts.${endpoint.replace('.json', '')}`,
      provider: 'yts',
      timeoutMs: REQUEST_TIMEOUT_MS,
      fetcher: this.options.fetch ?? fetch,
      parse: (body) => parseYtsResponse<T>(body, endpoint),
    });
  }
}
