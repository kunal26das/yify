import type {CatalogQuery} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_QUERY, genreRailQuery} from '@/core/domain/catalog';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import {utcDate} from '@/server/http/clock';
import {loadProviders, loadRegions} from '@/server/tmdb/reference';
import {loadAvailability} from '@/server/v2catalog/availability';
import type {CatalogContext} from '@/server/v2catalog/context';
import {loadFind} from '@/server/v2catalog/find';
import {loadCatalogHome} from '@/server/v2catalog/home';
import {listQueryKey, loadCatalogList, loadCatalogSearch, loadMovieReleases, loadMovieTitle} from '@/server/v2catalog/movies';
import {loadShow, loadShows, loadShowSeason} from '@/server/v2catalog/shows';
import {createTmdbHandler} from '../../../scripts/dev/tmdb-fixture-server.mjs';
import {installFakeClock} from './fakeClock';
import {resetServerState, stubFetch} from './fetchStub';
import {createLoaderFetch} from './loaderRecordings';

export const FIXTURE_NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
export const FIXTURE_REGIONS = ['IN', 'US'] as const;
export const FIXTURE_SHOW_PAGES = [1, 2] as const;
export const FIXTURE_FIND_IDS = ['tt0133093', 'tt0910001', 'tt0944947', 'tt2224026', 'tt4154756'] as const;
export const FIXTURE_AVAILABILITY_KEYS: readonly TitleKey[] = ['tv:944947'];
export const FIXTURE_SEARCH_TERMS = ['matrix', 'tt10838180', 'zxqvbnmlkjhg'] as const;
export const FIXTURE_LIST_QUERIES: readonly CatalogQuery[] = [
  DEFAULT_CATALOG_QUERY,
  genreRailQuery('sci-fi'),
  {...DEFAULT_CATALOG_QUERY, sort: 'download_count'},
  {...DEFAULT_CATALOG_QUERY, quality: '2160p', sort: 'download_count'},
  {...DEFAULT_CATALOG_QUERY, minimumRating: 7, sort: 'rating'},
  {...DEFAULT_CATALOG_QUERY, sort: 'like_count'},
  {genre: 'action', quality: '1080p', minimumRating: 7, sort: 'seeds', order: 'asc', page: 2},
];

function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function linkedTitleIds(value: unknown, type: MediaType): number[] {
  const ids = new Set<number>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    const {key} = node as {key?: unknown};
    const parsed = typeof key === 'string' ? parseTitleKey(key) : null;
    if (parsed !== null && parsed.type === type) ids.add(parsed.id);
    for (const child of Object.values(node)) visit(child);
  };
  visit(value);
  return [...ids].sort((a, b) => a - b);
}

async function keyed<K extends string | number, T>(keys: readonly K[], load: (key: K) => Promise<T>, keyOf: (key: K) => string = String): Promise<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const key of keys) result[keyOf(key)] = await load(key);
  return result;
}

export async function buildFixtures(): Promise<Map<string, string>> {
  const savedFixtures = process.env.YIFY_API_FIXTURES;
  const savedBase = process.env.TMDB_API_BASE_URL;
  delete process.env.YIFY_API_FIXTURES;
  delete process.env.TMDB_API_BASE_URL;
  resetServerState();
  const clock = installFakeClock(FIXTURE_NOW);
  const tmdb = createTmdbHandler({today: () => utcDate(FIXTURE_NOW)});
  const upstream = createLoaderFetch();
  const stub = stubFetch(async (request) => {
    if (new URL(request.url).hostname === 'api.themoviedb.org') return tmdb(request);
    return upstream.fetch(request);
  });
  const signal = new AbortController().signal;
  const context: CatalogContext = {signal, fetch: upstream.fetch};
  const files = new Map<string, string>();
  try {
    const home = (await loadCatalogHome(context)).body;
    files.set('home.json', serialize(home));
    const lists = await keyed(FIXTURE_LIST_QUERIES.map((query) => listQueryKey(query)), async (key) => {
      const query = FIXTURE_LIST_QUERIES.find((candidate) => listQueryKey(candidate) === key) ?? DEFAULT_CATALOG_QUERY;
      return (await loadCatalogList(query, context)).body;
    });
    files.set('lists.json', serialize(lists));
    const search = await keyed(FIXTURE_SEARCH_TERMS, async (term) => (await loadCatalogSearch(term, DEFAULT_CATALOG_QUERY, context)).body,
      (term) => listQueryKey(DEFAULT_CATALOG_QUERY, term));
    files.set('search.json', serialize(search));
    const movies = linkedTitleIds([home, lists, search], 'movie');
    for (let index = 0; index < movies.length; index += 1) {
      const id = movies[index];
      const title = (await loadMovieTitle(id, context)).body;
      files.set(`title.movie.${id}.json`, serialize(title));
      files.set(`releases.movie.${id}.json`, serialize((await loadMovieReleases(id, context)).body));
      for (const linked of linkedTitleIds(title, 'movie')) if (!movies.includes(linked)) movies.push(linked);
    }
    const shows = await keyed(FIXTURE_SHOW_PAGES, async (page) => (await loadShows(page, context)).body);
    files.set('shows.json', serialize(shows));
    for (const id of linkedTitleIds([home, shows], 'tv')) {
      const body = (await loadShow(id, context)).body;
      files.set(`title.tv.${id}.json`, serialize(body));
      for (const {season} of body.show.seasons) files.set(`season.tv.${id}.${season}.json`, serialize((await loadShowSeason(id, season, context)).body));
    }
    files.set('find.json', serialize(await keyed(FIXTURE_FIND_IDS, async (imdbId) => {
      const found = await loadFind(imdbId, signal);
      if (found === null) throw new Error(`The TMDB fixtures have no match for ${imdbId}`);
      return found.body;
    })));
    for (const region of FIXTURE_REGIONS) {
      files.set(`availability.${region}.json`, serialize((await loadAvailability(region, FIXTURE_AVAILABILITY_KEYS, context)).body));
      files.set(`providers.${region}.json`, serialize({v: 2, region, providers: (await loadProviders(region, signal)).value}));
    }
    files.set('regions.json', serialize({v: 2, regions: (await loadRegions(signal)).value}));
  } finally {
    stub.restore();
    clock.restore();
    resetServerState();
    if (savedFixtures === undefined) delete process.env.YIFY_API_FIXTURES;
    else process.env.YIFY_API_FIXTURES = savedFixtures;
    if (savedBase === undefined) delete process.env.TMDB_API_BASE_URL;
    else process.env.TMDB_API_BASE_URL = savedBase;
  }
  if (upstream.missing.length > 0) throw new Error(`Unrecorded upstream requests: ${upstream.missing.join(', ')}`);
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
