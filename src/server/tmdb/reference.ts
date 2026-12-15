import type {CatalogProvider, Region, RegionCode} from '@/core/domain/providers';
import type {Genre} from '@/core/domain/title';
import type {Cached} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {projectGenres, projectProviders, projectRegions} from './project';
import {genreList, providerList, watchRegions} from './requests';

export async function loadGenres(signal: AbortSignal, budget?: FetchBudget): Promise<Cached<Genre[]>> {
  const [movie, tv] = await Promise.all([genreList('movie')(signal, budget), genreList('tv')(signal, budget)]);
  return {value: projectGenres(movie.value.genres, tv.value.genres), source: combineSources([movie.source, tv.source])};
}

export async function loadRegions(signal: AbortSignal, budget?: FetchBudget): Promise<Cached<Region[]>> {
  const regions = await watchRegions()(signal, budget);
  return {value: projectRegions(regions.value.results), source: regions.source};
}

export async function loadProviders(region: RegionCode, signal: AbortSignal, budget?: FetchBudget): Promise<Cached<CatalogProvider[]>> {
  const [movie, tv] = await Promise.all([providerList('movie', region)(signal, budget), providerList('tv', region)(signal, budget)]);
  return {value: projectProviders(movie.value.results, tv.value.results, region), source: combineSources([movie.source, tv.source])};
}
