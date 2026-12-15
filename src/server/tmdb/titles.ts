import type {MediaType} from '@/core/domain/keys';
import type {PersonDetails, PersonSummary} from '@/core/domain/person';
import type {RegionCode} from '@/core/domain/providers';
import type {DiscoverParams, Paged} from '@/core/domain/search';
import type {MovieDetails, SeasonDetails, TitleDetails, TitleSummary, TvDetails} from '@/core/domain/title';
import {fixturesEnabled} from '@/server/env';
import {fixtureDiscoverPage} from '@/server/fixtures/discover';
import {fixturePopularPeople} from '@/server/fixtures/people';
import {fixtureMovie, fixturePerson, fixtureTv} from '@/server/fixtures/titles';
import {clock, utcDate} from '@/server/http/clock';
import type {Cached, CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {isUpstreamError} from '@/server/http/upstream';
import {defaultDiscoverParams, discoverQuery} from './discover';
import {record} from './dto';
import {page, personSummary, projectDetails, projectPerson, projectSeason, summaries} from './project';
import {discoverList, person, popularPeopleList, season, titleDetails, titleVideos} from './requests';
import {needsOriginalLanguageVideos, selectVideos} from './trailer';

export const DISCOVER_PAGE_SIZE = 20;

async function orNull<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) return null;
    throw error;
  }
}

function results(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export interface LoadedTitle extends Cached<TitleDetails> {
  partial: boolean;
}

export async function loadTitle(type: MediaType, id: number, region: RegionCode | null, signal: AbortSignal,
  budget?: FetchBudget): Promise<LoadedTitle | null> {
  const details = await orNull(titleDetails(type, id)(signal, budget));
  if (details === null || details.value.adult === true) return null;
  const raw = details.value;
  const originalLanguage = typeof raw.original_language === 'string' ? raw.original_language : '';
  const appended = results(record(raw.videos)?.results);
  let picked = selectVideos(appended, originalLanguage);
  const sources: CachedSource[] = [details.source];
  let partial = false;
  if (needsOriginalLanguageVideos(picked.trailer, originalLanguage)) {
    try {
      const extra = await titleVideos(type, id, originalLanguage)(signal, budget);
      sources.push(extra.source);
      picked = selectVideos([...appended, ...extra.value.results], originalLanguage);
    } catch (error) {
      if (signal.aborted) throw error;
      partial = !isUpstreamError(error, 'not_found');
    }
  }
  const title = projectDetails(raw, type, region, picked);
  return title === null ? null : {value: title, source: combineSources(sources), partial};
}

export async function loadPerson(id: number, signal: AbortSignal, budget?: FetchBudget): Promise<Cached<PersonDetails> | null> {
  const raw = await orNull(person(id)(signal, budget));
  if (raw === null) return null;
  const projected = projectPerson(raw.value);
  return projected === null ? null : {value: projected, source: raw.source};
}

export async function loadSeason(id: number, seasonNumber: number, signal: AbortSignal,
  budget?: FetchBudget): Promise<Cached<SeasonDetails> | null> {
  const raw = await orNull(season(id, seasonNumber)(signal, budget));
  return raw === null ? null : {value: projectSeason(raw.value, id), source: raw.source};
}

export async function loadDiscover(params: DiscoverParams, pageNumber: number, signal: AbortSignal,
  budget?: FetchBudget): Promise<Cached<Paged<TitleSummary>>> {
  const query = discoverQuery(params, pageNumber, utcDate(clock().now()));
  const list = await discoverList(params.type, query)(signal, budget);
  return {value: page(list.value, summaries(list.value.results, params.type, DISCOVER_PAGE_SIZE), pageNumber), source: list.source};
}

export async function getMovie(id: number, region: RegionCode | null, signal: AbortSignal): Promise<MovieDetails | null> {
  signal.throwIfAborted();
  if (fixturesEnabled()) return fixtureMovie(id, region);
  const loaded = await loadTitle('movie', id, region, signal);
  return loaded !== null && loaded.value.type === 'movie' ? loaded.value : null;
}

export async function getTv(id: number, region: RegionCode | null, signal: AbortSignal): Promise<TvDetails | null> {
  signal.throwIfAborted();
  if (fixturesEnabled()) return fixtureTv(id, region);
  const loaded = await loadTitle('tv', id, region, signal);
  return loaded !== null && loaded.value.type === 'tv' ? loaded.value : null;
}

export async function getPerson(id: number, signal: AbortSignal): Promise<PersonDetails | null> {
  signal.throwIfAborted();
  if (fixturesEnabled()) return fixturePerson(id);
  return (await loadPerson(id, signal))?.value ?? null;
}

export async function discover(type: MediaType, pageNumber: number, signal: AbortSignal): Promise<Paged<TitleSummary>> {
  signal.throwIfAborted();
  if (fixturesEnabled()) return {...fixtureDiscoverPage(type), page: pageNumber};
  return (await loadDiscover(defaultDiscoverParams(type), pageNumber, signal)).value;
}

export async function popularPeople(pageNumber: number, signal: AbortSignal): Promise<Paged<PersonSummary>> {
  signal.throwIfAborted();
  if (fixturesEnabled()) return {...fixturePopularPeople(), page: pageNumber};
  const list = await popularPeopleList(pageNumber)(signal);
  const people = list.value.results.map(personSummary).filter((item): item is PersonSummary => item !== null);
  return page(list.value, people, pageNumber);
}
