import type {TitleArtwork} from '@/core/domain/api';
import type {MediaType} from '@/core/domain/keys';
import {MAX_TITLE_ID} from '@/core/domain/keys';
import type {CatalogProvider, OfferType, Provider, Region, RegionAvailability, RegionCode} from '@/core/domain/providers';
import {text} from '@/server/http/text';
import type {TmdbFindDto, TmdbProviderDto, TmdbRecord, TmdbRegionDto} from './dto';
import {record} from './dto';

export const ARTWORK_OVERVIEW_MAX = 5000;
export const TITLE_MAX = 300;
export const PROVIDERS_MAX = 300;

const IMAGE_PATH = /^\/[A-Za-z0-9_-]{6,80}\.(jpg|jpeg|png|svg)$/;
const OFFER_SOURCES: readonly (readonly [string, OfferType])[] = [['flatrate', 'stream'], ['free', 'free'], ['ads', 'ads'], ['rent', 'rent'], ['buy', 'buy']];

export interface FoundTitle {
  type: MediaType;
  id: number;
  artwork: TitleArtwork;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function byName(a: {name: string}, b: {name: string}): number {
  return a.name.localeCompare(b.name, 'en');
}

export function tmdbId(value: unknown): number | null {
  const id = positive(value);
  return id !== null && id <= MAX_TITLE_ID ? id : null;
}

export function imagePath(value: unknown): string | null {
  return typeof value === 'string' && IMAGE_PATH.test(value) ? value : null;
}

export function artworkRating(value: unknown): number | null {
  const rating = finite(value);
  return rating === null || rating <= 0 || rating > 10 ? null : Math.round(rating * 10) / 10;
}

export function titleText(raw: TmdbRecord, type: MediaType): string {
  const primary = text(type === 'movie' ? raw.title : raw.name, TITLE_MAX);
  return primary || text(type === 'movie' ? raw.original_title : raw.original_name, TITLE_MAX) || text(raw.title ?? raw.name, TITLE_MAX);
}

function foundOf(raw: TmdbRecord | undefined, type: MediaType): FoundTitle | null {
  if (raw === undefined) return null;
  const id = tmdbId(raw.id);
  if (id === null) return null;
  return {
    type,
    id,
    artwork: {
      type,
      title: titleText(raw, type),
      overview: text(raw.overview, ARTWORK_OVERVIEW_MAX),
      posterPath: imagePath(raw.poster_path),
      backdropPath: imagePath(raw.backdrop_path),
      rating: artworkRating(raw.vote_average),
    },
  };
}

export function foundTitle(found: TmdbFindDto): FoundTitle | null {
  const movie = found.movie_results[0];
  if (movie !== undefined) return foundOf(movie, 'movie');
  return foundOf(found.tv_results[0], 'tv');
}

export function watchLink(value: unknown, region: RegionCode): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'www.themoviedb.org' || url.username || url.password || url.port
      || !/^\/(movie|tv)\/[1-9]\d*(?:-[^/]+)?\/watch\/?$/.test(url.pathname)
      || url.searchParams.get('locale') !== region) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function provider(raw: unknown, priority?: number | null): Provider | null {
  const entry = record(raw);
  if (entry === null) return null;
  const id = tmdbId(entry.provider_id);
  const name = text(entry.provider_name, 200);
  if (id === null || !name) return null;
  return {id, name, logoPath: imagePath(entry.logo_path), priority: priority ?? finite(entry.display_priority) ?? 999};
}

function byPriority(a: Provider, b: Provider): number {
  return a.priority - b.priority || byName(a, b);
}

export function emptyOffers(): Record<OfferType, Provider[]> {
  return {stream: [], free: [], ads: [], rent: [], buy: []};
}

export function availabilityFor(results: unknown, region: RegionCode | null): RegionAvailability {
  const regions = record(results);
  const entry = region === null || regions === null ? null : record(regions[region]);
  if (region === null || entry === null) {
    return {region: region ?? '', offers: emptyOffers(), link: null, attribution: 'JustWatch'};
  }
  const offers = emptyOffers();
  for (const [source, target] of OFFER_SOURCES) {
    const seen = new Set<number>();
    for (const raw of list(entry[source])) {
      const item = provider(raw);
      if (item === null || seen.has(item.id)) continue;
      seen.add(item.id);
      offers[target].push(item);
    }
    offers[target].sort(byPriority);
  }
  return {region, offers, link: watchLink(entry.link, region), attribution: 'JustWatch'};
}

export function projectRegions(regions: readonly TmdbRegionDto[]): Region[] {
  const seen = new Set<string>();
  const result: Region[] = [];
  for (const region of regions) {
    const name = text(region.english_name, 100);
    if (!name || seen.has(region.iso_3166_1)) continue;
    seen.add(region.iso_3166_1);
    result.push({code: region.iso_3166_1, name});
  }
  return result.sort((a, b) => byName(a, b) || a.code.localeCompare(b.code, 'en'));
}

export function projectProviders(movie: readonly TmdbProviderDto[], tv: readonly TmdbProviderDto[], region: RegionCode): CatalogProvider[] {
  const merged = new Map<number, CatalogProvider>();
  for (const [type, providers] of [['movie', movie], ['tv', tv]] as const) {
    for (const raw of providers) {
      const priorities = record(raw.display_priorities);
      const item = provider(raw, finite(priorities?.[region]) ?? finite(raw.display_priority) ?? 999);
      if (item === null) continue;
      const entry = merged.get(item.id) ?? {...item, types: []};
      if (!entry.types.includes(type)) entry.types.push(type);
      merged.set(item.id, entry);
    }
  }
  return [...merged.values()].sort(byPriority).slice(0, PROVIDERS_MAX);
}
