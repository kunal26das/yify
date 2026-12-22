import type {AvailabilityResponse, FindResponse, LegacyMovieResponse} from '@/core/domain/api';
import type {
  CatalogHomeResponse,
  CatalogListResponse,
  CatalogQuery,
  CatalogSearchResponse,
  MovieReleasesResponse,
  MovieSummary,
  MovieTitleResponse,
  ShowResponse,
  ShowSeasonResponse,
  ShowsResponse,
} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionAvailability, RegionCode} from '@/core/domain/providers';
import {listQueryKey} from '@/server/v2catalog/movies';
import availabilityIN from './v2/availability.IN.json';
import availabilityUS from './v2/availability.US.json';
import find from './v2/find.json';
import home from './v2/home.json';
import legacyMovie from './v2/legacyMovie.json';
import lists from './v2/lists.json';
import matrixReleases from './v2/releases.movie.38698.json';
import search from './v2/search.json';
import seasonOther from './v2/season.tv.910001.0.json';
import seasonOne from './v2/season.tv.910001.1.json';
import seasonTwo from './v2/season.tv.910001.2.json';
import shows from './v2/shows.json';
import matrixResurrections from './v2/title.movie.38698.json';
import lanternStreet from './v2/title.tv.910001.json';
import harborLights from './v2/title.tv.9100001.json';

const LISTS = lists as unknown as Readonly<Record<string, CatalogListResponse>>;
const SEARCH = search as unknown as Readonly<Record<string, CatalogSearchResponse>>;
const SHOWS = shows as unknown as Readonly<Record<string, ShowsResponse>>;
const FIND = find as unknown as Readonly<Record<string, FindResponse>>;
const LEGACY = legacyMovie as unknown as Readonly<Record<string, LegacyMovieResponse>>;
const AVAILABILITY: Readonly<Record<string, AvailabilityResponse>> = {
  IN: availabilityIN as unknown as AvailabilityResponse,
  US: availabilityUS as unknown as AvailabilityResponse,
};

const MOVIES: ReadonlyMap<number, MovieTitleResponse> = new Map(
  [matrixResurrections as unknown as MovieTitleResponse].map((body) => [body.title.id, body] as const),
);
const RELEASES: ReadonlyMap<number, MovieReleasesResponse> = new Map(
  [matrixReleases as unknown as MovieReleasesResponse].map((body) => [Number(body.key.slice('movie:'.length)), body] as const),
);
const SHOW_DETAILS: ReadonlyMap<number, ShowResponse> = new Map(
  [lanternStreet, harborLights].map((value) => value as unknown as ShowResponse).map((body) => [body.show.id, body] as const),
);
const SEASONS: ReadonlyMap<string, ShowSeasonResponse> = new Map(
  [seasonOther, seasonOne, seasonTwo].map((value) => value as unknown as ShowSeasonResponse).map((body) => [`${body.key}/${body.season}`, body] as const),
);
const KNOWN_AVAILABILITY: ReadonlySet<string> = new Set(Object.values(AVAILABILITY).flatMap((response) => Object.keys(response.items)));

function emptyPage(page: number): Omit<CatalogListResponse, 'v'> {
  return {page, totalPages: 0, totalResults: 0, hasMore: false, results: []};
}

function pool(): MovieSummary[] {
  const seen = new Map<number, MovieSummary>();
  const add = (items: readonly MovieSummary[]) => {
    for (const item of items) if (!seen.has(item.id)) seen.set(item.id, item);
  };
  for (const page of Object.values(LISTS)) add(page.results);
  for (const page of Object.values(SEARCH)) add(page.results);
  for (const body of MOVIES.values()) add(body.title.recommendations);
  return [...seen.values()];
}

export function fixtureHome(): CatalogHomeResponse {
  return home as unknown as CatalogHomeResponse;
}

export function fixtureList(query: CatalogQuery): CatalogListResponse {
  return LISTS[listQueryKey(query)] ?? {v: 2, ...emptyPage(query.page)};
}

export function fixtureSearch(q: string, query: CatalogQuery): CatalogSearchResponse {
  const term = q.trim();
  const recorded = SEARCH[listQueryKey(query, term)];
  if (recorded !== undefined) return recorded;
  if (query.page !== 1) return {v: 2, q: term, ...emptyPage(query.page)};
  const needle = term.toLowerCase();
  const results = pool().filter((movie) => movie.title.toLowerCase().includes(needle));
  return {v: 2, q: term, page: 1, totalPages: results.length > 0 ? 1 : 0, totalResults: results.length, hasMore: false, results};
}

export function fixtureMovie(id: number): MovieTitleResponse | null {
  return MOVIES.get(id) ?? null;
}

export function fixtureReleases(id: number): MovieReleasesResponse | null {
  return RELEASES.get(id) ?? null;
}

export function fixtureShows(page: number): ShowsResponse {
  return SHOWS[String(page)] ?? {v: 2, page, hasMore: false, results: []};
}

export function fixtureShow(id: number): ShowResponse | null {
  return SHOW_DETAILS.get(id) ?? null;
}

export function fixtureSeason(id: number, season: number): ShowSeasonResponse | null {
  return SEASONS.get(`tv:${id}/${season}`) ?? null;
}

export function fixtureFind(imdbId: string): FindResponse | null {
  return Object.hasOwn(FIND, imdbId) ? FIND[imdbId] : null;
}

export function fixtureLegacyMovie(v1Id: number): LegacyMovieResponse | null {
  const key = String(v1Id);
  return Object.hasOwn(LEGACY, key) ? LEGACY[key] : null;
}

function emptyAvailability(region: RegionCode): RegionAvailability {
  return {region, offers: {stream: [], free: [], ads: [], rent: [], buy: []}, link: null, attribution: 'JustWatch'};
}

export function fixtureAvailabilityResponse(region: RegionCode, keys: readonly TitleKey[]): AvailabilityResponse {
  const items: AvailabilityResponse['items'] = {};
  for (const key of keys) {
    items[key] = AVAILABILITY[region]?.items[key] ?? (KNOWN_AVAILABILITY.has(key) ? emptyAvailability(region) : null);
  }
  return {v: 2, region, items, failed: []};
}
