import type {
  AnimeAccessResponse,
  AvailabilityResponse,
  FindBatchResponse,
  FindResponse,
  GeoResponse,
  HealthResponse,
  MovieFactsResponse,
  ProvidersResponse,
  RegionsResponse,
  TitleArtwork,
} from '@/core/domain/api';
import {isImageRef} from '@/core/domain/artwork';
import type {
  AnimeCategory,
  AnimeRelease,
  AnimeResponse,
  CatalogCastMember,
  CatalogHeroItem,
  CatalogHomeResponse,
  CatalogListResponse,
  CatalogPage,
  CatalogRail,
  CatalogSearchResponse,
  EpisodeRelease,
  MovieGenre,
  MovieReleasesResponse,
  MovieRailId,
  MovieSummary,
  MovieTitle,
  MovieTitleResponse,
  Release,
  ShowDetails,
  ShowReleaseStatus,
  ShowResponse,
  ShowSeasonResponse,
  ShowSeasonSummary,
  ShowsResponse,
  ShowSummary,
} from '@/core/domain/catalog';
import {isCatalogGenre} from '@/core/domain/catalog';
import type {TitleFacts} from '@/core/domain/insights';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {MAX_TITLE_ID, parseTitleKey} from '@/core/domain/keys';
import {hasOwn} from '@/core/domain/objects';
import type {CatalogProvider, OfferType, Provider, Region, RegionAvailability, RegionCode} from '@/core/domain/providers';
import {OFFER_TYPES} from '@/core/domain/providers';
import type {Paged} from '@/core/domain/search';
import type {TitleSummary, Video, VideoType} from '@/core/domain/title';
import {ApiDecodeError} from './errors';
import {rememberSummary} from './summaryCache';

type Json = Record<string, unknown>;
type Members<T extends string> = Readonly<Record<T, true>>;

const REGION_CODE = /^[A-Z]{2}$/;
const YOUTUBE_KEY = /^[A-Za-z0-9_-]{11}$/;
const IMDB_ID = /^tt\d{7,10}$/;
const TITLE_ID = /^[1-9]\d{0,9}$/;

const MEDIA_TYPES: Members<MediaType> = {movie: true, tv: true};
const ANIME_CATEGORIES: Members<AnimeCategory> = {'english': true, 'non-english': true, 'raw': true, 'music-video': true};
const MOVIE_RAILS: Readonly<Record<MovieRailId, CatalogRail['kind']>> = {
  'just-added': 'landscape',
  'top-10': 'ranked',
  'uhd': 'posters',
  'top-rated': 'posters',
  'loved': 'posters',
};
const MOVIE_RAIL_KINDS: Members<Exclude<CatalogRail['kind'], 'shows'>> = {landscape: true, ranked: true, posters: true};
const SHOW_RELEASE_STATUSES: Members<ShowReleaseStatus> = {available: true, unavailable: true};
const VIDEO_TYPES: Members<VideoType> = {
  'Trailer': true,
  'Teaser': true,
  'Clip': true,
  'Featurette': true,
  'Behind the Scenes': true,
  'Bloopers': true,
  'Opening Credits': true,
};

function record(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function isMember<T extends string>(members: Members<T>, value: unknown): value is T {
  return typeof value === 'string' && hasOwn(members, value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNullableCount(value: unknown): value is number | null {
  return value === null || isCount(value);
}

function isId(value: unknown): value is number {
  return isCount(value) && value >= 1 && value <= MAX_TITLE_ID;
}

function imageRef(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  return isImageRef(value) ? value : null;
}

function isNullableRating(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10);
}

function isRegionCode(value: unknown): value is RegionCode {
  return typeof value === 'string' && REGION_CODE.test(value);
}

function isNullableYear(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999);
}

function list<T>(value: unknown[], decodeItem: (item: unknown) => T | null): T[] {
  const items: T[] = [];
  for (const item of value) {
    const decoded = decodeItem(item);
    if (decoded !== null) items.push(decoded);
  }
  return items;
}

function strings(value: unknown[]): string[] {
  return value.filter((item): item is string => typeof item === 'string');
}

function mediaTypes(value: unknown[]): MediaType[] {
  return value.filter((item): item is MediaType => isMember(MEDIA_TYPES, item));
}

function expectObject(body: unknown, route: string): Json {
  const data = record(body);
  if (data === null || data.v !== 2) throw new ApiDecodeError(route);
  return data;
}

function expect<T>(value: T | null, route: string): T {
  if (value === null) throw new ApiDecodeError(route);
  return value;
}

function titleKeyOf(type: unknown, id: unknown, key: unknown): {type: MediaType; id: number; key: TitleKey} | null {
  if (!isMember(MEDIA_TYPES, type) || !isId(id) || typeof key !== 'string') return null;
  const parsed = parseTitleKey(key);
  return parsed !== null && parsed.type === type && parsed.id === id ? parsed : null;
}

export function decodeMovieGenre(value: unknown): MovieGenre | null {
  const data = record(value);
  if (data === null || typeof data.name !== 'string' || data.name.length === 0) return null;
  if (data.slug !== null && !isCatalogGenre(data.slug)) return null;
  return {name: data.name, slug: data.slug};
}

function summaryFields(data: Json): TitleSummary | null {
  const parsed = titleKeyOf(data.type, data.id, data.key);
  const {slug, title, originalTitle, year, releaseDate, overview, rating, voteCount, genres, originalLanguage} = data;
  const posterPath = imageRef(data.posterPath);
  const backdropPath = imageRef(data.backdropPath);
  if (parsed === null || typeof slug !== 'string' || typeof title !== 'string' || title.length === 0) return null;
  if (typeof originalTitle !== 'string' || !isNullableYear(year) || !isNullableString(releaseDate) || typeof overview !== 'string') return null;
  if (posterPath === undefined || backdropPath === undefined || !isNullableRating(rating) || !isNullableCount(voteCount)) return null;
  if (!Array.isArray(genres) || typeof originalLanguage !== 'string') return null;
  return {
    key: parsed.key,
    type: parsed.type,
    id: parsed.id,
    slug,
    title,
    originalTitle,
    year,
    releaseDate,
    overview,
    posterPath,
    backdropPath,
    rating,
    voteCount,
    genres: list(genres, decodeMovieGenre),
    originalLanguage,
  };
}

function movieFields(data: Json): MovieSummary | null {
  const summary = summaryFields(data);
  return summary === null || summary.type !== 'movie' ? null : {...summary, type: 'movie'};
}

export function decodeTitleSummary(value: unknown): TitleSummary | null {
  const data = record(value);
  const summary = data === null ? null : summaryFields(data);
  if (summary !== null) rememberSummary(summary);
  return summary;
}

export function decodeMovieSummary(value: unknown): MovieSummary | null {
  const data = record(value);
  const summary = data === null ? null : movieFields(data);
  if (summary !== null) rememberSummary(summary);
  return summary;
}

export function decodeVideo(value: unknown): Video | null {
  const data = record(value);
  if (data === null) return null;
  const {key, type, name, official, language, publishedAt} = data;
  if (typeof key !== 'string' || !YOUTUBE_KEY.test(key) || !isMember(VIDEO_TYPES, type) || typeof name !== 'string') return null;
  if (typeof official !== 'boolean' || !isNullableString(language) || !isNullableString(publishedAt)) return null;
  return {key, type, name, official, language, publishedAt};
}

function decodeNullableVideo(value: unknown): Video | null | undefined {
  if (value === null) return null;
  return decodeVideo(value) ?? undefined;
}

export function decodeRegion(value: unknown): Region | null {
  const data = record(value);
  if (data === null || !isRegionCode(data.code) || typeof data.name !== 'string') return null;
  return {code: data.code, name: data.name};
}

function providerFields(data: Json): Provider | null {
  const {id, name, priority} = data;
  const logoPath = imageRef(data.logoPath);
  if (!isId(id) || typeof name !== 'string' || logoPath === undefined) return null;
  if (typeof priority !== 'number' || !Number.isFinite(priority)) return null;
  return {id, name, logoPath, priority};
}

export function decodeProvider(value: unknown): Provider | null {
  const data = record(value);
  return data === null ? null : providerFields(data);
}

export function decodeCatalogProvider(value: unknown): CatalogProvider | null {
  const data = record(value);
  if (data === null || !Array.isArray(data.types)) return null;
  const provider = providerFields(data);
  return provider === null ? null : {...provider, types: mediaTypes(data.types)};
}

function decodeOffers(value: unknown): Record<OfferType, Provider[]> | null {
  const offers = record(value);
  if (offers === null || OFFER_TYPES.some((type) => !Array.isArray(offers[type]))) return null;
  const providers = (type: OfferType): Provider[] => {
    const items = offers[type];
    return Array.isArray(items) ? list(items, decodeProvider) : [];
  };
  return {stream: providers('stream'), free: providers('free'), ads: providers('ads'), rent: providers('rent'), buy: providers('buy')};
}

export function decodeRegionAvailability(value: unknown): RegionAvailability | null {
  const data = record(value);
  const offers = decodeOffers(data?.offers);
  if (data === null || offers === null || data.attribution !== 'JustWatch' || !isNullableString(data.link)) return null;
  if (typeof data.region !== 'string' || (data.region !== '' && !isRegionCode(data.region))) return null;
  return {region: data.region, offers, link: data.link, attribution: 'JustWatch'};
}

function decodeCastMember(value: unknown): CatalogCastMember | null {
  const data = record(value);
  if (data === null) return null;
  const profilePath = imageRef(data.profilePath);
  if (typeof data.name !== 'string' || data.name.length === 0 || typeof data.character !== 'string' || profilePath === undefined) return null;
  return {name: data.name, character: data.character, profilePath};
}

export function decodeMovieTitle(value: unknown): MovieTitle | null {
  const data = record(value);
  const summary = data === null ? null : movieFields(data);
  if (data === null || summary === null) return null;
  const {runtimeMinutes, certification, imdbId, downloadCount, screenshots, cast, recommendations} = data;
  const posterLargePath = imageRef(data.posterLargePath);
  const trailer = decodeNullableVideo(data.trailer);
  if (posterLargePath === undefined || !isNullableCount(runtimeMinutes) || !isNullableString(certification)) return null;
  if (!(imdbId === null || (typeof imdbId === 'string' && IMDB_ID.test(imdbId))) || !isNullableCount(downloadCount)) return null;
  if (trailer === undefined || !Array.isArray(screenshots) || !Array.isArray(cast) || !Array.isArray(recommendations)) return null;
  rememberSummary(summary);
  return {
    ...summary,
    posterLargePath,
    runtimeMinutes,
    certification,
    imdbId,
    downloadCount,
    trailer,
    screenshots: strings(screenshots).filter(isImageRef),
    cast: list(cast, decodeCastMember),
    recommendations: list(recommendations, decodeMovieSummary),
  };
}

function decodeRelease(value: unknown): Release | null {
  const data = record(value);
  if (data === null) return null;
  const {quality, type, codec, bitDepth, audioChannels, size, seeds, peers} = data;
  if (typeof quality !== 'string' || typeof type !== 'string' || typeof codec !== 'string' || typeof bitDepth !== 'string') return null;
  if (typeof audioChannels !== 'string' || typeof size !== 'string' || !isCount(seeds) || !isCount(peers)) return null;
  return {quality, type, codec, bitDepth, audioChannels, size, seeds, peers};
}

export function decodeEpisodeRelease(value: unknown): EpisodeRelease | null {
  const data = record(value);
  if (data === null) return null;
  const {id, season, episode, name, sizeBytes, seeds, peers, releasedAt} = data;
  if (!isId(id) || !isCount(season) || !isCount(episode) || typeof name !== 'string' || !isCount(sizeBytes)) return null;
  if (!isCount(seeds) || !isCount(peers) || typeof releasedAt !== 'string') return null;
  return {id, season, episode, name, sizeBytes, seeds, peers, releasedAt};
}

function showKeyOf(data: Json): {id: number; key: TitleKey} | null {
  const parsed = titleKeyOf(data.type, data.id, data.key);
  return parsed !== null && parsed.type === 'tv' ? parsed : null;
}

export function decodeShowSummary(value: unknown): ShowSummary | null {
  const data = record(value);
  const parsed = data === null ? null : showKeyOf(data);
  if (data === null || parsed === null) return null;
  const {imdbId, slug, title, episodeCount, updatedAt} = data;
  const thumbnailPath = imageRef(data.thumbnailPath);
  const latestEpisode = decodeEpisodeRelease(data.latestEpisode);
  if (typeof imdbId !== 'string' || !IMDB_ID.test(imdbId) || typeof slug !== 'string' || typeof title !== 'string' || title.length === 0) return null;
  if (!isCount(episodeCount) || typeof updatedAt !== 'string' || thumbnailPath === undefined || latestEpisode === null) return null;
  return {key: parsed.key, type: 'tv', id: parsed.id, imdbId, slug, title, episodeCount, latestEpisode, updatedAt, thumbnailPath};
}

function decodeShowSeasonSummary(value: unknown): ShowSeasonSummary | null {
  const data = record(value);
  return data !== null && isCount(data.season) && isCount(data.releaseCount) ? {season: data.season, releaseCount: data.releaseCount} : null;
}

export function decodeShowDetails(value: unknown): ShowDetails | null {
  const data = record(value);
  const parsed = data === null ? null : showKeyOf(data);
  if (data === null || parsed === null) return null;
  const {imdbId, slug, title, updatedAt, releaseStatus, releaseCount, seasons} = data;
  const thumbnailPath = imageRef(data.thumbnailPath);
  const latestEpisode = data.latestEpisode === null ? null : decodeEpisodeRelease(data.latestEpisode);
  if (typeof imdbId !== 'string' || !IMDB_ID.test(imdbId) || typeof slug !== 'string' || !(title === null || (typeof title === 'string' && title.length > 0))) return null;
  if (thumbnailPath === undefined || !isNullableString(updatedAt) || (data.latestEpisode !== null && latestEpisode === null)) return null;
  if (!isMember(SHOW_RELEASE_STATUSES, releaseStatus) || !isCount(releaseCount) || !Array.isArray(seasons)) return null;
  return {
    key: parsed.key, type: 'tv', id: parsed.id, imdbId, slug, title, thumbnailPath, updatedAt, latestEpisode,
    releaseStatus, releaseCount, seasons: list(seasons, decodeShowSeasonSummary),
  };
}

function decodeHeroItem(value: unknown): CatalogHeroItem | null {
  const data = record(value);
  const summary = decodeMovieSummary(value);
  const trailer = decodeNullableVideo(data?.trailer);
  return summary === null || trailer === undefined ? null : {...summary, trailer};
}

function decodeCatalogRail(value: unknown): CatalogRail | null {
  const data = record(value);
  if (data === null || !Array.isArray(data.items)) return null;
  if (data.id === 'latest-episodes') return data.kind === 'shows' ? {id: 'latest-episodes', kind: 'shows', items: list(data.items, decodeShowSummary)} : null;
  if (typeof data.id !== 'string' || !hasOwn(MOVIE_RAILS, data.id) || !isMember(MOVIE_RAIL_KINDS, data.kind)) return null;
  const id = data.id as MovieRailId;
  if (MOVIE_RAILS[id] !== data.kind) return null;
  return {id, kind: data.kind, items: list(data.items, decodeMovieSummary)};
}

export function decodeArtwork(value: unknown): TitleArtwork | null {
  const data = record(value);
  if (data === null || !isMember(MEDIA_TYPES, data.type) || typeof data.title !== 'string' || typeof data.overview !== 'string') return null;
  const posterPath = imageRef(data.posterPath);
  const backdropPath = imageRef(data.backdropPath);
  if (posterPath === undefined || backdropPath === undefined || !isNullableRating(data.rating)) return null;
  return {type: data.type, title: data.title, overview: data.overview, posterPath, backdropPath, rating: data.rating};
}

export function decodePaged<T>(body: unknown, route: string, decodeItem: (item: unknown) => T | null): Paged<T> {
  const data = record(body);
  if (data === null || !isCount(data.page) || data.page < 1 || !isCount(data.totalPages) || !isCount(data.totalResults)) {
    throw new ApiDecodeError(route);
  }
  if (!Array.isArray(data.results)) throw new ApiDecodeError(route);
  return {page: data.page, totalPages: data.totalPages, totalResults: data.totalResults, results: list(data.results, decodeItem)};
}

function decodeCatalogPage(body: unknown, route: string): CatalogPage<MovieSummary> {
  const data = expectObject(body, route);
  if (typeof data.hasMore !== 'boolean') throw new ApiDecodeError(route);
  return {...decodePaged(body, route, decodeMovieSummary), hasMore: data.hasMore};
}

export function decodeCatalogHomeResponse(body: unknown): CatalogHomeResponse {
  const data = expectObject(body, 'home');
  if (typeof data.generatedAt !== 'string' || !Array.isArray(data.hero) || !Array.isArray(data.rails)) throw new ApiDecodeError('home');
  return {v: 2, generatedAt: data.generatedAt, hero: list(data.hero, decodeHeroItem), rails: list(data.rails, decodeCatalogRail)};
}

export function decodeCatalogListResponse(body: unknown): CatalogListResponse {
  return {v: 2, ...decodeCatalogPage(body, 'discover')};
}

export function decodeCatalogSearchResponse(body: unknown): CatalogSearchResponse {
  const data = expectObject(body, 'search');
  if (typeof data.q !== 'string') throw new ApiDecodeError('search');
  return {v: 2, q: data.q, ...decodeCatalogPage(body, 'search')};
}

export function decodeMovieTitleResponse(body: unknown): MovieTitleResponse {
  const data = expectObject(body, 'title');
  return {v: 2, title: expect(decodeMovieTitle(data.title), 'title')};
}

export function decodeMovieReleasesResponse(body: unknown): MovieReleasesResponse {
  const data = expectObject(body, 'releases');
  const parsed = typeof data.key === 'string' ? parseTitleKey(data.key) : null;
  if (parsed === null || parsed.type !== 'movie' || !Array.isArray(data.releases)) throw new ApiDecodeError('releases');
  return {v: 2, key: parsed.key, releases: list(data.releases, decodeRelease)};
}

export function decodeShowsResponse(body: unknown): ShowsResponse {
  const data = expectObject(body, 'shows');
  if (!isCount(data.page) || data.page < 1 || typeof data.hasMore !== 'boolean' || !Array.isArray(data.results)) throw new ApiDecodeError('shows');
  return {v: 2, page: data.page, hasMore: data.hasMore, results: list(data.results, decodeShowSummary)};
}

export function decodeShowResponse(body: unknown): ShowResponse {
  const data = expectObject(body, 'title');
  return {v: 2, show: expect(decodeShowDetails(data.show), 'title')};
}

export function decodeShowSeasonResponse(body: unknown): ShowSeasonResponse {
  const data = expectObject(body, 'season');
  const parsed = typeof data.key === 'string' ? parseTitleKey(data.key) : null;
  if (parsed === null || parsed.type !== 'tv' || !isCount(data.season) || !Array.isArray(data.episodes)) throw new ApiDecodeError('season');
  return {v: 2, key: parsed.key, season: data.season, episodes: list(data.episodes, decodeEpisodeRelease)};
}

export function decodeRegionsResponse(body: unknown): RegionsResponse {
  const data = expectObject(body, 'regions');
  if (!Array.isArray(data.regions)) throw new ApiDecodeError('regions');
  return {v: 2, regions: list(data.regions, decodeRegion)};
}

export function decodeProvidersResponse(body: unknown): ProvidersResponse {
  const data = expectObject(body, 'providers');
  if (!isRegionCode(data.region) || !Array.isArray(data.providers)) throw new ApiDecodeError('providers');
  return {v: 2, region: data.region, providers: list(data.providers, decodeCatalogProvider)};
}

export function decodeAvailabilityResponse(body: unknown): AvailabilityResponse {
  const data = expectObject(body, 'availability');
  const items = record(data.items);
  if (!isRegionCode(data.region) || items === null || !Array.isArray(data.failed)) throw new ApiDecodeError('availability');
  const decoded: Partial<Record<TitleKey, RegionAvailability | null>> = {};
  for (const [key, value] of Object.entries(items)) {
    const parsed = parseTitleKey(key);
    if (parsed === null) continue;
    if (value === null) {
      decoded[parsed.key] = null;
      continue;
    }
    const availability = decodeRegionAvailability(value);
    if (availability !== null) decoded[parsed.key] = availability;
  }
  const failed: TitleKey[] = [];
  for (const key of data.failed) {
    const parsed = typeof key === 'string' ? parseTitleKey(key) : null;
    if (parsed !== null) failed.push(parsed.key);
  }
  return {v: 2, region: data.region, items: decoded, failed};
}

export function decodeFindResponse(body: unknown): FindResponse {
  const data = expectObject(body, 'find');
  if (typeof data.imdbId !== 'string' || !IMDB_ID.test(data.imdbId)) throw new ApiDecodeError('find');
  return {v: 2, imdbId: data.imdbId, artwork: expect(decodeArtwork(data.artwork), 'find')};
}

export function decodeFindBatchResponse(body: unknown): FindBatchResponse {
  const data = expectObject(body, 'find');
  const items = record(data.items);
  if (items === null || !Array.isArray(data.failed)) throw new ApiDecodeError('find');
  const decoded: FindBatchResponse['items'] = {};
  for (const [imdbId, value] of Object.entries(items)) {
    if (!IMDB_ID.test(imdbId)) continue;
    if (value === null) {
      decoded[imdbId] = null;
      continue;
    }
    const artwork = decodeArtwork(value);
    if (artwork !== null) decoded[imdbId] = artwork;
  }
  const failed = data.failed.filter((imdbId): imdbId is string => typeof imdbId === 'string' && IMDB_ID.test(imdbId));
  return {v: 2, items: decoded, failed};
}

function decodeTitleFacts(value: unknown): TitleFacts | null {
  const data = record(value);
  if (data === null || !isNullableCount(data.runtimeMinutes) || !Array.isArray(data.genres)) return null;
  return {runtimeMinutes: data.runtimeMinutes, genres: strings(data.genres).filter((name) => name.length > 0)};
}

export function decodeMovieFactsResponse(body: unknown): MovieFactsResponse {
  const data = expectObject(body, 'facts');
  const items = record(data.items);
  if (items === null || !Array.isArray(data.failed)) throw new ApiDecodeError('facts');
  const decoded: MovieFactsResponse['items'] = {};
  for (const [id, value] of Object.entries(items)) {
    if (!TITLE_ID.test(id) || !isId(Number(id))) continue;
    if (value === null) {
      decoded[id] = null;
      continue;
    }
    const facts = decodeTitleFacts(value);
    if (facts !== null) decoded[id] = facts;
  }
  return {v: 2, items: decoded, failed: data.failed.filter(isId)};
}

export function decodeGeoResponse(body: unknown): GeoResponse {
  const data = expectObject(body, 'geo');
  if (data.country !== null && !isRegionCode(data.country)) throw new ApiDecodeError('geo');
  return {v: 2, country: data.country};
}

export function decodeAnimeRelease(value: unknown): AnimeRelease | null {
  const data = record(value);
  if (data === null) return null;
  const {id, title, category, uploadedAt, size, seeds, peers, downloadCount} = data;
  if (!isCount(id) || id < 1 || typeof title !== 'string' || title.length === 0 || !isMember(ANIME_CATEGORIES, category)) return null;
  if (typeof uploadedAt !== 'string' || !Number.isFinite(Date.parse(uploadedAt)) || typeof size !== 'string' || size.length === 0) return null;
  if (!isCount(seeds) || !isCount(peers) || !isCount(downloadCount)) return null;
  return {id, title, category, uploadedAt, size, seeds, peers, downloadCount};
}

export function decodeAnimeResponse(body: unknown): AnimeResponse {
  const data = expectObject(body, 'anime');
  if (!Array.isArray(data.releases)) throw new ApiDecodeError('anime');
  return {v: 2, releases: list(data.releases, decodeAnimeRelease)};
}

export function decodeAnimeAccessResponse(body: unknown): AnimeAccessResponse {
  const data = expectObject(body, 'anime');
  if (data.allowed !== true || Object.keys(data).length !== 2) throw new ApiDecodeError('anime');
  return {v: 2, allowed: true};
}

export function decodeHealthResponse(body: unknown): HealthResponse {
  const data = expectObject(body, 'health');
  if (data.ok !== true || data.upstream !== 'ok') throw new ApiDecodeError('health');
  return {v: 2, ok: true, upstream: 'ok'};
}
