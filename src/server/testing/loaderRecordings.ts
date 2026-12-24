import type {CatalogRecording} from '@/server/sources/fixtures/fixtureFetch';
import {catalogRecording, recordingResponse} from '@/server/sources/fixtures/fixtureFetch';
import spec from '@/server/sources/fixtures/loaderRecordings.json';
import recordings from '@/server/sources/fixtures/recordings.json';

export const MOVIES_BASE = 'https://movies-api.accel.li/api/v2/';
export const SHOWS_BASE = 'https://eztvx.to/api/';

interface MovieList {
  query: string;
  movieCount: number;
  movies: number[];
}

interface MovieDetail {
  id: number;
  suggestions: number[];
}

interface ShowPage {
  query: string;
  imdbId?: string;
  torrentsCount: number;
  torrents: number[];
}

interface FailedPage {
  query: string;
  status: number;
}

interface LoaderSpec {
  origin: string;
  movieLists: MovieList[];
  movieDetails: MovieDetail[];
  showPages: ShowPage[];
  failedShowPages: FailedPage[];
  torrents: {id: number}[];
}

type Recorded = CatalogRecording & {origin: string};

const RECORDED = (recordings as {responses: Recorded[]}).responses;
const SPEC = spec as LoaderSpec;
const LIST_ONLY_FIELDS: ReadonlySet<string> = new Set(['summary', 'synopsis', 'state']);

function itemsOf(prefix: string, field: 'movies' | 'torrents'): Map<number, unknown> {
  const items = new Map<number, unknown>();
  for (const entry of RECORDED) {
    if (!entry.url.startsWith(prefix)) continue;
    const json = entry.json as {data?: Record<string, unknown>} & Record<string, unknown>;
    const list = (field === 'movies' ? json.data?.movies : json.torrents) as {id: number}[] | undefined;
    for (const item of list ?? []) if (!items.has(item.id)) items.set(item.id, item);
  }
  return items;
}

export const RECORDED_MOVIES: ReadonlyMap<number, unknown> = new Map([
  ...itemsOf(`${MOVIES_BASE}movie_suggestions.json`, 'movies'),
  ...itemsOf(`${MOVIES_BASE}list_movies.json`, 'movies'),
]);

const TORRENTS = new Map<number, unknown>([...itemsOf(`${SHOWS_BASE}get-torrents`, 'torrents'), ...SPEC.torrents.map((item) => [item.id, item] as const)]);

function pick(items: ReadonlyMap<number, unknown>, id: number, kind: string): unknown {
  const item = items.get(id);
  if (item === undefined) throw new Error(`loaderRecordings.json names an unrecorded ${kind} ${id}`);
  return item;
}

function moviesResponse(url: string, data: Record<string, unknown>): Recorded {
  return {
    origin: SPEC.origin,
    url,
    status: 200,
    contentType: 'application/json; charset=utf-8',
    json: {status: 'ok', status_message: 'Query was successful', data, '@meta': {api_version: 2, execution_time: '0 ms'}},
  };
}

function movieList(list: MovieList): Recorded {
  const params = new URLSearchParams(list.query);
  const data: Record<string, unknown> = {movie_count: list.movieCount, limit: Number(params.get('limit')), page_number: Number(params.get('page'))};
  if (list.movies.length > 0) data.movies = list.movies.map((id) => pick(RECORDED_MOVIES, id, 'movie'));
  return moviesResponse(`${MOVIES_BASE}list_movies.json?${list.query}`, data);
}

function detailOf(id: number): Record<string, unknown> {
  const detail: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(pick(RECORDED_MOVIES, id, 'movie') as Record<string, unknown>)) {
    if (field === 'summary') detail.description_intro = value;
    else if (!LIST_ONLY_FIELDS.has(field)) detail[field] = value;
  }
  return detail;
}

function movieDetail(entry: MovieDetail): Recorded[] {
  const details = `${MOVIES_BASE}movie_details.json?movie_id=${entry.id}&with_images=true&with_cast=true`;
  if (catalogRecording(details) !== undefined) throw new Error(`loaderRecordings.json composes details recordings.json already holds for movie ${entry.id}`);
  return [
    moviesResponse(details, {movie: detailOf(entry.id)}),
    moviesResponse(`${MOVIES_BASE}movie_suggestions.json?movie_id=${entry.id}`, {
      movie_count: entry.suggestions.length,
      movies: entry.suggestions.map((id) => pick(RECORDED_MOVIES, id, 'movie')),
    }),
  ];
}

function showPage(page: ShowPage): Recorded {
  const params = new URLSearchParams(page.query);
  const json: Record<string, unknown> = {};
  if (page.imdbId !== undefined) json.imdb_id = page.imdbId;
  json.torrents_count = page.torrentsCount;
  json.limit = Number(params.get('limit'));
  json.page = Number(params.get('page'));
  if (page.torrents.length > 0) json.torrents = page.torrents.map((id) => pick(TORRENTS, id, 'show release'));
  return {origin: SPEC.origin, url: `${SHOWS_BASE}get-torrents?${page.query}`, status: 200, contentType: 'application/json', json};
}

function failedShowPage(page: FailedPage): Recorded {
  return {origin: SPEC.origin, url: `${SHOWS_BASE}get-torrents?${page.query}`, status: page.status, contentType: 'text/plain', text: 'Bad Gateway'};
}

export const LOADER_RECORDINGS: readonly Recorded[] = [
  ...SPEC.movieLists.map(movieList),
  ...SPEC.movieDetails.flatMap(movieDetail),
  ...SPEC.showPages.map(showPage),
  ...SPEC.failedShowPages.map(failedShowPage),
];

const BY_URL = new Map(LOADER_RECORDINGS.map((entry) => [entry.url, entry]));

export function loaderRecording(url: string): CatalogRecording | undefined {
  return BY_URL.get(url) ?? catalogRecording(url);
}

export interface LoaderFetch {
  fetch: typeof fetch;
  urls: string[];
  missing: string[];
}

export function createLoaderFetch(override?: (url: string) => Response | Promise<Response> | null): LoaderFetch {
  const urls: string[] = [];
  const missing: string[] = [];
  const loaderFetch: typeof fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    urls.push(url);
    const custom = await override?.(url);
    if (custom) return custom;
    const entry = loaderRecording(url);
    if (entry === undefined) {
      missing.push(url);
      return new Response('Not recorded', {status: 404, headers: {'Content-Type': 'text/plain'}});
    }
    return recordingResponse(entry);
  };
  return {fetch: loaderFetch, urls, missing};
}
