import type {AvailabilityResponse, FindResponse} from '@/core/domain/api';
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
import {hasOwn} from '@/core/domain/objects';
import type {RegionAvailability, RegionCode} from '@/core/domain/providers';
import {listQueryKey} from '@/server/v2catalog/movies';
import availabilityIN from './v2/availability.IN.json';
import availabilityUS from './v2/availability.US.json';
import find from './v2/find.json';
import home from './v2/home.json';
import lists from './v2/lists.json';
import releases23 from './v2/releases.movie.23.json';
import releases24 from './v2/releases.movie.24.json';
import releases28 from './v2/releases.movie.28.json';
import releases29 from './v2/releases.movie.29.json';
import releases26977 from './v2/releases.movie.26977.json';
import releases38130 from './v2/releases.movie.38130.json';
import releases38698 from './v2/releases.movie.38698.json';
import releases38746 from './v2/releases.movie.38746.json';
import releases38982 from './v2/releases.movie.38982.json';
import releases39166 from './v2/releases.movie.39166.json';
import releases40617 from './v2/releases.movie.40617.json';
import releases59406 from './v2/releases.movie.59406.json';
import releases80687 from './v2/releases.movie.80687.json';
import releases80688 from './v2/releases.movie.80688.json';
import releases80689 from './v2/releases.movie.80689.json';
import releases80691 from './v2/releases.movie.80691.json';
import search from './v2/search.json';
import show910001Season0 from './v2/season.tv.910001.0.json';
import show910001Season1 from './v2/season.tv.910001.1.json';
import show910001Season2 from './v2/season.tv.910001.2.json';
import show9100001Season1 from './v2/season.tv.9100001.1.json';
import show9100003Season1 from './v2/season.tv.9100003.1.json';
import show9100003Season2 from './v2/season.tv.9100003.2.json';
import show9100004Season1 from './v2/season.tv.9100004.1.json';
import show9100005Season3 from './v2/season.tv.9100005.3.json';
import show9100005Season4 from './v2/season.tv.9100005.4.json';
import show9100006Season0 from './v2/season.tv.9100006.0.json';
import show9100006Season1 from './v2/season.tv.9100006.1.json';
import shows from './v2/shows.json';
import movie23 from './v2/title.movie.23.json';
import movie24 from './v2/title.movie.24.json';
import movie28 from './v2/title.movie.28.json';
import movie29 from './v2/title.movie.29.json';
import movie26977 from './v2/title.movie.26977.json';
import movie38130 from './v2/title.movie.38130.json';
import movie38698 from './v2/title.movie.38698.json';
import movie38746 from './v2/title.movie.38746.json';
import movie38982 from './v2/title.movie.38982.json';
import movie39166 from './v2/title.movie.39166.json';
import movie40617 from './v2/title.movie.40617.json';
import movie59406 from './v2/title.movie.59406.json';
import movie80687 from './v2/title.movie.80687.json';
import movie80688 from './v2/title.movie.80688.json';
import movie80689 from './v2/title.movie.80689.json';
import movie80691 from './v2/title.movie.80691.json';
import show910001 from './v2/title.tv.910001.json';
import show9100001 from './v2/title.tv.9100001.json';
import show9100002 from './v2/title.tv.9100002.json';
import show9100003 from './v2/title.tv.9100003.json';
import show9100004 from './v2/title.tv.9100004.json';
import show9100005 from './v2/title.tv.9100005.json';
import show9100006 from './v2/title.tv.9100006.json';

const LISTS = lists as unknown as Readonly<Record<string, CatalogListResponse>>;
const SEARCH = search as unknown as Readonly<Record<string, CatalogSearchResponse>>;
const SHOWS = shows as unknown as Readonly<Record<string, ShowsResponse>>;
const FIND = find as unknown as Readonly<Record<string, FindResponse>>;
const AVAILABILITY: Readonly<Record<string, AvailabilityResponse>> = {
  IN: availabilityIN as unknown as AvailabilityResponse,
  US: availabilityUS as unknown as AvailabilityResponse,
};

const MOVIES: ReadonlyMap<number, MovieTitleResponse> = new Map(
  [
    movie23,
    movie24,
    movie28,
    movie29,
    movie26977,
    movie38130,
    movie38698,
    movie38746,
    movie38982,
    movie39166,
    movie40617,
    movie59406,
    movie80687,
    movie80688,
    movie80689,
    movie80691,
  ].map((value) => value as unknown as MovieTitleResponse).map((body) => [body.title.id, body] as const),
);
const RELEASES: ReadonlyMap<number, MovieReleasesResponse> = new Map(
  [
    releases23,
    releases24,
    releases28,
    releases29,
    releases26977,
    releases38130,
    releases38698,
    releases38746,
    releases38982,
    releases39166,
    releases40617,
    releases59406,
    releases80687,
    releases80688,
    releases80689,
    releases80691,
  ].map((value) => value as unknown as MovieReleasesResponse).map((body) => [Number(body.key.slice('movie:'.length)), body] as const),
);
const SHOW_DETAILS: ReadonlyMap<number, ShowResponse> = new Map(
  [
    show910001,
    show9100001,
    show9100002,
    show9100003,
    show9100004,
    show9100005,
    show9100006,
  ].map((value) => value as unknown as ShowResponse).map((body) => [body.show.id, body] as const),
);
const SEASONS: ReadonlyMap<string, ShowSeasonResponse> = new Map(
  [
    show910001Season0,
    show910001Season1,
    show910001Season2,
    show9100001Season1,
    show9100003Season1,
    show9100003Season2,
    show9100004Season1,
    show9100005Season3,
    show9100005Season4,
    show9100006Season0,
    show9100006Season1,
  ].map((value) => value as unknown as ShowSeasonResponse).map((body) => [`${body.key}/${body.season}`, body] as const),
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
  return hasOwn(FIND, imdbId) ? FIND[imdbId] : null;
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
