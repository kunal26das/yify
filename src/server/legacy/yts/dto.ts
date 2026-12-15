export type YtsEndpoint = 'list_movies.json' | 'movie_details.json' | 'movie_suggestions.json' | 'movie_parental_guides.json';

export type YtsRecord = Record<string, unknown>;

export interface YtsEnvelope {
  status: 'ok';
  data: YtsRecord;
}

export class YtsMovieNotFoundError extends Error {
  constructor() {
    super('The movie is no longer in the catalog.');
    this.name = 'YtsMovieNotFoundError';
  }
}

export class YtsRejectedError extends Error {
  constructor() {
    super('The catalog rejected the request.');
    this.name = 'YtsRejectedError';
  }
}

export class YtsShapeError extends Error {
  constructor(part: string) {
    super(`The catalog returned an invalid ${part}.`);
    this.name = 'YtsShapeError';
  }
}

export function ytsRecord(value: unknown): value is YtsRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function positiveInteger(value: unknown, minimum: number): boolean {
  return Number.isSafeInteger(value) && Number(value) >= minimum;
}

export function parseYtsResponse(body: unknown, endpoint: YtsEndpoint): YtsEnvelope {
  if (!ytsRecord(body) || !['ok', 'error'].includes(String(body.status))) throw new YtsShapeError('envelope');
  if (body.status === 'error') throw new YtsRejectedError();
  if (!ytsRecord(body.data)) throw new YtsShapeError('envelope');
  const data = body.data;
  if (endpoint === 'list_movies.json' && (!positiveInteger(data.movie_count, 0) || !positiveInteger(data.page_number, 1)
    || !positiveInteger(data.limit, 1))) throw new YtsShapeError('pagination');
  if (endpoint === 'movie_details.json') {
    if (!ytsRecord(data.movie)) throw new YtsShapeError('movie');
    if (data.movie.id === 0 && data.movie.title === null) throw new YtsMovieNotFoundError();
  }
  const movies = endpoint === 'movie_details.json' ? [data.movie] : data.movies;
  const missingSuggestions = endpoint === 'movie_suggestions.json' && data.movie_count === 0
    && Array.isArray(movies) && movies.length === 1 && ytsRecord(movies[0]) && movies[0].id === 0 && movies[0].title === null;
  if (movies !== undefined && !missingSuggestions) {
    if (!Array.isArray(movies) || movies.some((movie) => !ytsRecord(movie) || !positiveInteger(movie.id, 1) || typeof movie.title !== 'string')) {
      throw new YtsShapeError('movie');
    }
    if (movies.some((movie) => ytsRecord(movie) && ((movie.genres != null && !Array.isArray(movie.genres))
      || (movie.cast != null && !Array.isArray(movie.cast)) || (movie.torrents != null && !Array.isArray(movie.torrents))))) {
      throw new YtsShapeError('movie collections');
    }
  }
  if (data.parental_guides !== undefined && (!Array.isArray(data.parental_guides)
    || data.parental_guides.some((guide) => !ytsRecord(guide) || typeof guide.type !== 'string' || typeof guide.parental_guide_text !== 'string'))) {
    throw new YtsShapeError('parental guides');
  }
  return {status: 'ok', data: missingSuggestions ? {...data, movies: []} : data};
}
