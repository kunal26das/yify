import {normalizeSearchQuery} from '@/core/api/endpoints';
import type {MediaType} from '@/core/domain/keys';
import type {PersonSummary} from '@/core/domain/person';
import type {OfferType, RegionCode} from '@/core/domain/providers';
import type {DiscoverParams, DiscoverSort, SearchType, SearchUrlState} from '@/core/domain/search';
import {DEFAULT_SEARCH_URL_STATE} from '@/core/domain/search';
import type {Genre} from '@/core/domain/title';

export type SearchMode = 'start' | 'search' | 'browse';
export type SheetName = 'type' | 'genre' | 'year' | 'rating' | 'sort';

export interface YearPreset {
  label: string;
  from: number | null;
  to: number | null;
}

export interface TypeChange {
  state: SearchUrlState;
  clearedFilters: boolean;
}

export const SERVICE_OFFERS: readonly OfferType[] = ['stream', 'free', 'ads'];
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2199;

export const TYPE_OPTIONS: readonly {type: SearchType; label: string}[] = [
  {type: 'all', label: 'All'},
  {type: 'movie', label: 'Movies'},
  {type: 'tv', label: 'TV shows'},
  {type: 'person', label: 'People'},
];

export const SORT_OPTIONS: readonly {sort: DiscoverSort; label: string}[] = [
  {sort: 'popular', label: 'Most popular'},
  {sort: 'rating', label: 'Highest rated'},
  {sort: 'release', label: 'Newest first'},
  {sort: 'title', label: 'Title A–Z'},
];

export const YEAR_PRESETS: readonly YearPreset[] = [
  {label: '2020s', from: 2020, to: 2029},
  {label: '2010s', from: 2010, to: 2019},
  {label: '2000s', from: 2000, to: 2009},
  {label: '1990s', from: 1990, to: 1999},
  {label: '1980s', from: 1980, to: 1989},
  {label: 'Before 1980', from: null, to: 1979},
];

export const RATING_OPTIONS: readonly number[] = [5, 6, 7, 8];

const YEAR_INPUT = /^\d{4}$/;

export function hasQuery(state: SearchUrlState): boolean {
  return normalizeSearchQuery(state.q).length > 0;
}

export function hasFilters(state: SearchUrlState): boolean {
  return activeFilterCount(state) > 0;
}

export function activeFilterCount(state: SearchUrlState): number {
  return [
    state.genres.length > 0,
    state.yearFrom !== null || state.yearTo !== null,
    state.ratingMin !== null,
    state.providers.length > 0 || state.monetization.length > 0,
    state.language !== null,
  ].filter(Boolean).length;
}

export function searchMode(state: SearchUrlState): SearchMode {
  if (hasQuery(state)) return 'search';
  if (state.type === 'person') return 'start';
  if (state.type === 'movie' || state.type === 'tv' || hasFilters(state)) return 'browse';
  return 'start';
}

export function browseType(state: SearchUrlState): MediaType {
  return state.type === 'tv' ? 'tv' : 'movie';
}

export function discoverParamsFor(state: SearchUrlState, region: RegionCode): DiscoverParams {
  const filtered = state.providers.length > 0 || state.monetization.length > 0;
  return {
    type: browseType(state),
    genres: state.genres,
    providers: state.providers,
    monetization: state.monetization,
    region: filtered ? region : null,
    sort: state.sort,
    yearFrom: state.yearFrom,
    yearTo: state.yearTo,
    ratingMin: state.ratingMin,
    language: state.language,
  };
}

export function withQuery(state: SearchUrlState, q: string): SearchUrlState {
  return {...state, q};
}

export function withoutFilters(state: SearchUrlState): SearchUrlState {
  return {...state, genres: [], providers: [], monetization: [], yearFrom: null, yearTo: null, ratingMin: null, language: null};
}

function supportedGenres(ids: readonly number[], genres: readonly Genre[], type: MediaType): number[] {
  if (genres.length === 0) return [...ids];
  return ids.filter((id) => genres.some((genre) => genre.id === id && genre.types.includes(type)));
}

export function withType(state: SearchUrlState, type: SearchType, genres: readonly Genre[] = []): TypeChange {
  if (type === 'person') {
    return {state: {...DEFAULT_SEARCH_URL_STATE, q: state.q, type}, clearedFilters: hasFilters(state)};
  }
  if (type === 'all' && !hasQuery(state)) {
    return {state: {...DEFAULT_SEARCH_URL_STATE, type}, clearedFilters: false};
  }
  if (type === 'all') return {state: {...state, type}, clearedFilters: false};
  return {state: {...state, type, genres: supportedGenres(state.genres, genres, type)}, clearedFilters: false};
}

export function withGenre(state: SearchUrlState, id: number | null): SearchUrlState {
  return {...state, genres: id === null ? [] : [id]};
}

export function withYears(state: SearchUrlState, from: number | null, to: number | null): SearchUrlState {
  if (from !== null && to !== null && from > to) return {...state, yearFrom: to, yearTo: from};
  return {...state, yearFrom: from, yearTo: to};
}

export function withRating(state: SearchUrlState, min: number | null): SearchUrlState {
  return {...state, ratingMin: min};
}

export function withSort(state: SearchUrlState, sort: DiscoverSort): SearchUrlState {
  return {...state, sort};
}

export function servicesActive(state: SearchUrlState): boolean {
  return state.providers.length > 0;
}

export function withServices(state: SearchUrlState, services: readonly number[]): SearchUrlState {
  return {...state, providers: [...services], monetization: [...SERVICE_OFFERS]};
}

export function withoutServices(state: SearchUrlState): SearchUrlState {
  return {...state, providers: [], monetization: []};
}

export function typeLabel(type: SearchType): string {
  return TYPE_OPTIONS.find((option) => option.type === type)?.label ?? 'All';
}

export function typeChipValue(state: SearchUrlState, mode: SearchMode): string | null {
  if (mode === 'browse') return typeLabel(browseType(state));
  return state.type === 'all' ? null : typeLabel(state.type);
}

export function sortLabel(sort: DiscoverSort): string {
  return SORT_OPTIONS.find((option) => option.sort === sort)?.label ?? 'Most popular';
}

export function yearPreset(from: number | null, to: number | null): YearPreset | null {
  return YEAR_PRESETS.find((preset) => preset.from === from && preset.to === to) ?? null;
}

export function yearLabel(from: number | null, to: number | null): string | null {
  if (from === null && to === null) return null;
  const preset = yearPreset(from, to);
  if (preset !== null) return preset.label;
  if (from !== null && to !== null) return from === to ? String(from) : `${from}–${to}`;
  return from !== null ? `From ${from}` : `Until ${to}`;
}

export function isCustomYearRange(state: SearchUrlState): boolean {
  return (state.yearFrom !== null || state.yearTo !== null) && yearPreset(state.yearFrom, state.yearTo) === null;
}

export function parseYearInput(text: string): number | null {
  const trimmed = text.trim();
  if (!YEAR_INPUT.test(trimmed)) return null;
  const year = Number(trimmed);
  return year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
}

export function customYearRange(fromText: string, toText: string): {from: number | null; to: number | null} | null {
  const fromEmpty = fromText.trim().length === 0;
  const toEmpty = toText.trim().length === 0;
  if (fromEmpty && toEmpty) return null;
  const from = fromEmpty ? null : parseYearInput(fromText);
  const to = toEmpty ? null : parseYearInput(toText);
  if ((!fromEmpty && from === null) || (!toEmpty && to === null)) return null;
  if (from !== null && to !== null && from > to) return {from: to, to: from};
  return {from, to};
}

export function ratingLabel(min: number | null): string | null {
  if (min === null) return null;
  return `${Number.isInteger(min) ? String(min) : min.toFixed(1)}+`;
}

export function genresFor(genres: readonly Genre[], type: MediaType): Genre[] {
  return genres.filter((genre) => genre.types.includes(type));
}

export function genreLabel(ids: readonly number[], genres: readonly Genre[]): string | null {
  if (ids.length === 0) return null;
  const names = ids.flatMap((id) => {
    const genre = genres.find((candidate) => candidate.id === id);
    return genre === undefined ? [] : [genre.name];
  });
  if (names.length > 0) return names.join(', ');
  return ids.length === 1 ? '1 genre' : `${ids.length} genres`;
}

export function personMeta(person: PersonSummary): string | undefined {
  const parts = [person.knownForDepartment, person.knownFor[0]?.title ?? null].filter((part): part is string => typeof part === 'string' && part.length > 0);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}
