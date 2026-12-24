export interface Movie {
  id: number;
  imdbCode: string;
  title: string;
  titleLong: string;
  year: number;
  rating: number;
  runtimeMinutes: number;
  genres: string[];
  summary: string;
  language: string;
  mpaRating: string;
  posterUrls: string[];
  backgroundImageUrl?: string;
  ytTrailerCode?: string;
  thumbnailUrls?: string[];
}

export interface CastMember {
  name: string;
  character: string;
  imdbCode?: string;
  imageUrl?: string;
}

export interface Torrent {
  url: string;
  hash: string;
  quality: string;
  type: string;
  videoCodec: string;
  bitDepth: string;
  audioChannels: string;
  seeds: number;
  peers: number;
  size: string;
  sizeBytes: number;
  uploadedAt: Date;
}

export interface MovieDetails extends Movie {
  descriptionIntro?: string;
  descriptionFull: string;
  synopsis: string;
  ytTrailerCode: string;
  likeCount?: number;
  downloadCount?: number;
  screenshotUrls: string[];
  screenshotThumbUrls: string[];
  cast: CastMember[];
  torrents: Torrent[];
}

export interface ParentalGuide {
  type: string;
  text: string;
}

export interface ShowEpisode {
  id: number;
  title: string;
  season: number;
  episode: number;
  releasedAt: Date;
  thumbnailUrl?: string;
  magnetUrl: string;
  seeds: number;
  peers: number;
  sizeBytes: number;
}

export interface Show {
  imdbId: string;
  imdbCode: string;
  title: string;
  episodeCount: number;
  latestEpisode: ShowEpisode;
  thumbnailUrl?: string;
  updatedAt: Date;
}

export interface ListMoviesResult {
  movies: Movie[];
  pageNumber: number;
  movieCount: number;
  hasMore: boolean;
}

export interface ListShowsResult {
  shows: Show[];
  pageNumber: number;
  hasMore: boolean;
}

export type CatalogEndpoint = 'movies' | 'movie' | 'suggestions' | 'parental-guides' | 'shows' | 'episodes';

const BLOCKED_FIELDS = new Set(['torrent', 'hash', 'infoHash', 'info_hash', 'url',
  'magnetUrl', 'magnet_url', 'torrentUrl', 'torrent_url', 'download_count',
  'size_bytes']);

function invalid(): never {
  throw new Error('The catalog returned an invalid metadata response.');
}

function object(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  return value;
}

function optionalText(value: unknown): string | undefined {
  return value == null ? undefined : text(value);
}

function numeric(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return invalid();
  return value;
}

function integer(value: unknown, minimum = 0): number {
  const result = numeric(value);
  if (!Number.isSafeInteger(result) || result < minimum) return invalid();
  return result;
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid();
  return value;
}

function array<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) return invalid();
  return value.map(parse);
}

function imageUrl(value: unknown): string {
  const result = text(value);
  try {
    const url = new URL(result);
    if (url.protocol !== 'https:' || url.username || url.password) return invalid();
  } catch {
    return invalid();
  }
  return result;
}

function optionalImage(value: unknown): string | undefined {
  return value == null ? undefined : imageUrl(value);
}

function date(value: unknown): Date {
  const result = new Date(text(value));
  if (!Number.isFinite(result.getTime())) return invalid();
  return result;
}

export function metadataOnly(value: unknown): void {
  if (typeof value === 'string') {
    if (/magnet\s*:|urn:btih:|\.torrent(?:$|[?\s#])/i.test(value)) invalid();
  } else if (Array.isArray(value)) {
    value.forEach(metadataOnly);
  } else if (value != null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (BLOCKED_FIELDS.has(key)) invalid();
      metadataOnly(item);
    }
  }
}

export function movie(value: unknown): Movie {
  const item = object(value);
  return {
    id: integer(item.id, 1),
    imdbCode: text(item.imdbCode),
    title: text(item.title),
    titleLong: text(item.titleLong),
    year: integer(item.year),
    rating: numeric(item.rating),
    runtimeMinutes: numeric(item.runtimeMinutes),
    genres: array(item.genres, text),
    summary: text(item.summary),
    language: text(item.language),
    mpaRating: text(item.mpaRating),
    posterUrls: array(item.posterUrls, imageUrl),
    backgroundImageUrl: optionalImage(item.backgroundImageUrl),
    ytTrailerCode: optionalText(item.ytTrailerCode),
    thumbnailUrls: item.thumbnailUrls == null ? undefined : array(item.thumbnailUrls, imageUrl),
  };
}

function castMember(value: unknown): CastMember {
  const item = object(value);
  return {
    name: text(item.name),
    character: text(item.character),
    imdbCode: optionalText(item.imdbCode),
    imageUrl: optionalImage(item.imageUrl),
  };
}

function torrent(value: unknown): Torrent {
  const item = object(value);
  return {
    url: '',
    hash: '',
    quality: text(item.quality),
    type: text(item.type),
    videoCodec: text(item.videoCodec),
    bitDepth: text(item.bitDepth),
    audioChannels: text(item.audioChannels),
    seeds: integer(item.seeds),
    peers: integer(item.peers),
    size: text(item.size),
    sizeBytes: integer(item.sizeBytes),
    uploadedAt: date(item.uploadedAt),
  };
}

export function movieDetails(value: unknown): MovieDetails {
  const item = object(value);
  return {
    ...movie(item),
    descriptionIntro: optionalText(item.descriptionIntro),
    descriptionFull: text(item.descriptionFull),
    synopsis: text(item.synopsis),
    ytTrailerCode: text(item.ytTrailerCode),
    likeCount: item.likeCount == null ? undefined : numeric(item.likeCount),
    ...(item.downloadCount == null ? {} : {downloadCount: integer(item.downloadCount)}),
    screenshotUrls: array(item.screenshotUrls, imageUrl),
    screenshotThumbUrls: array(item.screenshotThumbUrls, imageUrl),
    cast: array(item.cast, castMember),
    torrents: item.torrents == null ? [] : array(item.torrents, torrent),
  };
}

function episode(value: unknown): ShowEpisode {
  const item = object(value);
  return {
    id: integer(item.id, 1),
    title: text(item.title),
    season: integer(item.season),
    episode: integer(item.episode),
    releasedAt: date(item.releasedAt),
    thumbnailUrl: optionalImage(item.thumbnailUrl),
    magnetUrl: '',
    seeds: item.seeds == null ? 0 : integer(item.seeds),
    peers: item.peers == null ? 0 : integer(item.peers),
    sizeBytes: item.sizeBytes == null ? 0 : integer(item.sizeBytes),
  };
}

function show(value: unknown): Show {
  const item = object(value);
  return {
    imdbId: text(item.imdbId),
    imdbCode: text(item.imdbCode),
    title: text(item.title),
    episodeCount: integer(item.episodeCount),
    latestEpisode: episode(item.latestEpisode),
    thumbnailUrl: optionalImage(item.thumbnailUrl),
    updatedAt: date(item.updatedAt),
  };
}

export function listMovies(value: unknown): ListMoviesResult {
  const result = object(value);
  return {movies: array(result.movies, movie), pageNumber: integer(result.pageNumber, 1),
    movieCount: integer(result.movieCount), hasMore: boolean(result.hasMore)};
}

export function suggestions(value: unknown): Movie[] {
  return array(value, movie);
}

export function parentalGuides(value: unknown): ParentalGuide[] {
  return array(value, (item) => {
    const guide = object(item);
    return {type: text(guide.type), text: text(guide.text)};
  });
}

export function listShows(value: unknown): ListShowsResult {
  const result = object(value);
  return {shows: array(result.shows, show), pageNumber: integer(result.pageNumber, 1), hasMore: boolean(result.hasMore)};
}

export function listEpisodes(value: unknown): ShowEpisode[] {
  return array(value, episode);
}

export const CATALOG_PARSERS: Readonly<Record<CatalogEndpoint, (value: unknown) => unknown>> = {
  'movies': listMovies,
  'movie': movieDetails,
  'suggestions': suggestions,
  'parental-guides': parentalGuides,
  'shows': listShows,
  'episodes': listEpisodes,
};

export function parseCatalogResponse(endpoint: CatalogEndpoint, value: unknown): unknown {
  metadataOnly(value);
  return CATALOG_PARSERS[endpoint](value);
}
