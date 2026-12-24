import {catalogEnvironment} from '@/server/env';
import type {CatalogEnvironment} from '@/server/env';
import {NyaaAnimeRepository} from '@/server/sources/nyaa/nyaa';
import type {CatalogRepositories} from './handler';
import type {CatalogRepositoryOptions} from './sourceRepositories';
import {createMovieRepository, createShowRepository} from './sourceRepositories';

export type {CatalogRepositoryOptions} from './sourceRepositories';

export function createCatalogRepositories(
  environment: CatalogEnvironment = catalogEnvironment(),
  options: CatalogRepositoryOptions = {},
): CatalogRepositories {
  const movies = createMovieRepository(environment, options);
  const shows = createShowRepository(environment, options);
  return {
    anime: new NyaaAnimeRepository({signal: options.signal, fetch: options.fetch, onResponse: options.onResponse}),
    movies,
    shows,
  };
}
