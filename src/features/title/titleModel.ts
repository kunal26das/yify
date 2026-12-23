import {APP_NAME} from '@/core/config/app';
import type {EpisodeRelease, MovieTitle, Release, ShowDetails, ShowSeasonSummary} from '@/core/domain/catalog';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import type {OfferType, Provider, RegionAvailability} from '@/core/domain/providers';
import {OFFER_TYPES} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import type {ProviderMonetization} from '@/core/platform/telemetry/events';
import type {RailPersonItem, RailStillItem} from '@/core/ui/components/Rail';
import {formatRuntime} from '@/core/ui/format';

export interface ProviderOffer {
  provider: Provider;
  type: OfferType;
}

export interface ProviderRowModel {
  key: 'services' | OfferType;
  label: string;
  offers: ProviderOffer[];
}

export interface DetailRow {
  label: string;
  value: string;
}

export interface SeasonCard {
  seasonNumber: number;
  label: string;
  meta: string;
}

export interface TitleImage {
  path: string;
  kind: 'still' | 'poster' | 'backdrop';
}

export interface NoticeRelease {
  quality: string;
  label: string;
  size: string;
  seeds: number;
  peers: number;
}

export const TITLE_COPY = {
  fallbackTitle: 'Title',
  play: 'Play trailer',
  watchlistOff: 'Watchlist',
  watchlistOn: 'On watchlist',
  watchedOff: 'Mark watched',
  watchedOn: 'Watched',
  list: 'Add to list',
  share: 'Share',
  moreOptions: 'More options',
  where: 'Where to watch',
  yourServices: 'Your services',
  attribution: 'Streaming data from JustWatch',
  changeCountry: 'Change country',
  pickServices: 'Pick your services to see them first',
  streamingError: "Couldn't load streaming options.",
  loadingStreaming: 'Loading streaming options',
  overview: 'Overview',
  cast: 'Cast',
  seasons: 'Seasons',
  otherReleases: 'Other releases',
  qualities: 'Available qualities',
  releasesUnavailable: 'Episode releases unavailable',
  releasesErrorTitle: 'Episode releases couldn’t load',
  releasesErrorBody: 'Try again to load the releases for this series.',
  moreLikeThis: 'More like this',
  images: 'Images',
  details: 'Details',
  copyLink: 'Copy link',
  movieNotFoundTitle: "We couldn't find this movie",
  movieNotFoundBody: 'This movie is no longer available in the catalog.',
  goHome: 'Go to Home',
  pageError: "Couldn't load this title",
  loadingTitle: 'Loading title',
  added: 'Added to Watchlist',
  removed: 'Removed from Watchlist',
  signInHint: 'Saved on this device. Sign in to sync.',
  signIn: 'Sign in',
  markedWatched: 'Marked as watched',
  addDetails: 'Add details',
  logWithDetails: 'Log with details',
  watchlistFull: 'Your watchlist is full (2,000 titles). Remove some titles to add more.',
  diaryFull: 'Your diary is full. Remove some entries to add more.',
  linkCopied: 'Link copied',
  refreshFailed: "Couldn't refresh. Showing saved results.",
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
} as const;

export const NOTICE_COPY = {
  title: "Downloads aren't available",
  purpose: "This app is a browsing companion for discovering movies — ratings, trailers, cast, and release details. The file listings you see here are shown for information only, and downloading them isn't supported in this app.",
  safety: 'Many titles are protected by copyright, and we want to keep things safe and legal for everyone. To watch this movie, please check your favorite streaming service, digital store, or local cinema.',
  dismiss: 'Got it',
} as const;

export const RELEASE_FALLBACK_LABEL = 'Release';
export const EPISODE_RELEASE_TYPE = 'episode';

export const SEASON_COPY = {
  notFound: "We couldn't find this season",
  notFoundBody: 'This season is no longer listed in the catalog.',
  error: "Couldn't load this season",
  empty: 'No episodes listed yet.',
  picker: 'Seasons',
  loading: 'Loading episodes',
} as const;

export const OFFER_LABELS: Readonly<Record<OfferType, string>> = {
  stream: 'Stream',
  free: 'Free',
  ads: 'With ads',
  rent: 'Rent',
  buy: 'Buy',
};

export const PROVIDER_MONETIZATION: Readonly<Record<OfferType, ProviderMonetization>> = {
  stream: 'flatrate',
  free: 'free',
  ads: 'ads',
  rent: 'rent',
  buy: 'buy',
};

export const JUSTWATCH_URL = 'https://www.justwatch.com';
export const CAST_LIMIT = 20;
export const IMAGE_LIMIT = 20;
export const ASIDE_SIMILAR_LIMIT = 6;
export const OVERVIEW_LINES = 4;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

const LANGUAGES: Readonly<Record<string, string>> = {
  ar: 'Arabic', bn: 'Bengali', cn: 'Cantonese', cs: 'Czech', da: 'Danish', de: 'German', el: 'Greek', en: 'English',
  es: 'Spanish', fa: 'Persian', fi: 'Finnish', fr: 'French', he: 'Hebrew', hi: 'Hindi', hu: 'Hungarian', id: 'Indonesian',
  it: 'Italian', ja: 'Japanese', kn: 'Kannada', ko: 'Korean', ml: 'Malayalam', mr: 'Marathi', nl: 'Dutch', no: 'Norwegian',
  pa: 'Punjabi', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sv: 'Swedish', ta: 'Tamil', te: 'Telugu',
  th: 'Thai', tl: 'Tagalog', tr: 'Turkish', uk: 'Ukrainian', ur: 'Urdu', vi: 'Vietnamese', xx: 'No language', zh: 'Mandarin',
};

function present(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value !== '';
}

function displayName(code: string, type: 'language' | 'region'): string | null {
  const Names = (Intl as {DisplayNames?: typeof Intl.DisplayNames}).DisplayNames;
  if (typeof Names !== 'function') return null;
  try {
    const name = new Names(['en'], {type}).of(code);
    return name === undefined || name === '' || name === code ? null : name;
  } catch {
    return null;
  }
}

export function parseIsoDate(value: string | null): {year: number; month: number; day: number} | null {
  const match = value === null ? null : ISO_DATE.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return {year, month, day};
}

export function yearOf(value: string | null): number | null {
  return parseIsoDate(value)?.year ?? null;
}

export function formatDate(value: string | null): string | null {
  const date = parseIsoDate(value);
  return date === null ? null : `${date.day} ${MONTHS[date.month - 1]} ${date.year}`;
}

export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function languageName(code: string): string {
  const clean = code.trim().toLowerCase();
  if (clean === '') return '';
  if (Object.hasOwn(LANGUAGES, clean)) return LANGUAGES[clean];
  return displayName(clean, 'language') ?? clean.toUpperCase();
}

export function regionName(code: string, regions: readonly {code: string; name: string}[]): string {
  const known = regions.find((region) => region.code === code);
  if (known !== undefined) return known.name;
  return displayName(code, 'region') ?? code;
}

export function snapshotOf(title: TitleSummary): TitleSnapshot {
  return {title: title.title, year: title.year, posterPath: title.posterPath, slug: title.slug};
}

export function providerRows(availability: RegionAvailability, services: readonly number[]): ProviderRowModel[] {
  const mine = new Set(services);
  const listed = new Set<number>();
  const yours: ProviderOffer[] = [];
  for (const type of OFFER_TYPES) {
    for (const provider of availability.offers[type]) {
      if (!mine.has(provider.id) || listed.has(provider.id)) continue;
      listed.add(provider.id);
      yours.push({provider, type});
    }
  }
  const rows: ProviderRowModel[] = yours.length > 0 ? [{key: 'services', label: TITLE_COPY.yourServices, offers: yours}] : [];
  for (const type of OFFER_TYPES) {
    const seen = new Set<number>();
    const offers: ProviderOffer[] = [];
    for (const provider of availability.offers[type]) {
      if (listed.has(provider.id) || seen.has(provider.id)) continue;
      seen.add(provider.id);
      offers.push({provider, type});
    }
    if (offers.length > 0) rows.push({key: type, label: OFFER_LABELS[type], offers});
  }
  return rows;
}

export function hasOffers(availability: RegionAvailability): boolean {
  return OFFER_TYPES.some((type) => availability.offers[type].length > 0);
}

export function emptyAvailabilityCopy(country: string): string {
  return `Not available to stream, rent or buy in ${country} right now.`;
}

export function movieMeta(header: TitleSummary, movie: MovieTitle | null): string {
  if (movie === null) return header.year === null ? '' : String(header.year);
  return [movie.year === null ? null : String(movie.year), formatRuntime(movie.runtimeMinutes), movie.certification].filter(present).join(' · ');
}

export function showMeta(show: ShowDetails): string {
  if (show.releaseStatus === 'unavailable') return TITLE_COPY.releasesUnavailable;
  const seasons = show.seasons.filter((season) => season.season > 0).length;
  const latest = show.latestEpisode;
  return [
    seasons > 0 ? countLabel(seasons, 'season', 'seasons') : null,
    latest === null ? null : `Latest: ${episodeCode(latest)}`,
  ].filter(present).join(' · ');
}

export function movieDetailRows(movie: MovieTitle): DetailRow[] {
  const rows: DetailRow[] = [];
  if (movie.year !== null) rows.push({label: 'Year', value: String(movie.year)});
  const runtime = formatRuntime(movie.runtimeMinutes);
  if (runtime !== null) rows.push({label: 'Runtime', value: runtime});
  const language = languageName(movie.originalLanguage);
  if (language !== '') rows.push({label: 'Language', value: language});
  if (movie.certification !== null && movie.certification !== '') rows.push({label: 'Rated', value: movie.certification});
  return rows;
}

export function castItems(movie: MovieTitle): RailPersonItem[] {
  return movie.cast.slice(0, CAST_LIMIT).map((member) => ({
    kind: 'person',
    name: member.name,
    role: member.character,
    profilePath: member.profilePath,
  }));
}

export function seasonLabel(seasonNumber: number): string {
  return seasonNumber === 0 ? TITLE_COPY.otherReleases : `Season ${seasonNumber}`;
}

export function orderedSeasons(seasons: readonly ShowSeasonSummary[]): ShowSeasonSummary[] {
  return [...seasons].sort((a, b) => b.season - a.season);
}

export function seasonCards(seasons: readonly ShowSeasonSummary[]): SeasonCard[] {
  return orderedSeasons(seasons).map((season) => ({
    seasonNumber: season.season,
    label: seasonLabel(season.season),
    meta: season.releaseCount > 0 ? countLabel(season.releaseCount, 'release', 'releases') : '',
  }));
}

export function titleImages(movie: MovieTitle): TitleImage[] {
  const images: TitleImage[] = movie.screenshots.slice(0, IMAGE_LIMIT).map((path) => ({path, kind: 'still'}));
  if (images.length === 0 && movie.backdropPath !== null) images.push({path: movie.backdropPath, kind: 'backdrop'});
  return images;
}

export function stillItems(images: readonly TitleImage[]): RailStillItem[] {
  return images.slice(0, IMAGE_LIMIT).map((image, index) => ({kind: 'still', path: image.path, index}));
}

export function shareMessage(title: string, year: number | null): string {
  return year === null ? `${title} on ${APP_NAME}` : `${title} (${year}) on ${APP_NAME}`;
}

export function overviewLimit(windowClass: 'compact' | 'medium' | 'expanded' | null, lines: number): number {
  const perLine = windowClass === 'expanded' ? 90 : windowClass === 'medium' ? 70 : 40;
  return perLine * lines;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function episodeCode(episode: Pick<EpisodeRelease, 'season' | 'episode'>): string {
  if (episode.season === 0 && episode.episode === 0) return 'Release';
  return `S${pad(episode.season)}E${pad(episode.episode)}`;
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const gigabytes = bytes / 1_000_000_000;
  if (gigabytes >= 1) return `${gigabytes.toFixed(2)} GB`;
  return `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
}

export function releasedOn(value: string): string | null {
  return formatDate(value);
}

export function episodeMeta(episode: EpisodeRelease): string {
  return [
    formatSize(episode.sizeBytes),
    countLabel(episode.seeds, 'seed', 'seeds'),
    countLabel(episode.peers, 'peer', 'peers'),
    releasedOn(episode.releasedAt),
  ].filter(present).join(' · ');
}

export function releaseLabel(release: Pick<Release, 'type' | 'codec'>): string {
  return [release.type.trim(), release.codec.trim()].filter(present).join(' · ') || RELEASE_FALLBACK_LABEL;
}

export function swarmLine(seeds: number, peers: number): string {
  return [countLabel(seeds, 'seed', 'seeds'), countLabel(peers, 'peer', 'peers')].join(' · ');
}

export function releaseCardLabel(release: NoticeRelease): string {
  return `${release.quality} ${release.label}, ${release.size}`;
}

export function movieNotice(release: Release): NoticeRelease {
  return {quality: release.quality, label: releaseLabel(release), size: release.size, seeds: release.seeds, peers: release.peers};
}

export function episodeNotice(episode: EpisodeRelease): NoticeRelease {
  return {quality: episodeCode(episode), label: EPISODE_RELEASE_TYPE, size: formatSize(episode.sizeBytes), seeds: episode.seeds, peers: episode.peers};
}

export function episodeLabel(episode: EpisodeRelease): string {
  return [episodeCode(episode), episode.name, episodeMeta(episode)].filter(present).join('. ');
}

export function seasonSummaryLine(episodes: readonly EpisodeRelease[]): string {
  return countLabel(episodes.length, 'release', 'releases');
}

const ROUTE_ID = /^(\d{1,10})(?:-[a-z0-9-]*)?$/;

export function routeTitleKey(type: MediaType, raw: string | string[] | undefined): TitleKey | null {
  const match = ROUTE_ID.exec((Array.isArray(raw) ? raw[0] : raw) ?? '');
  return match ? parseTitleKey(`${type}:${Number(match[1])}`)?.key ?? null : null;
}

export function parseSeasonNumber(raw: string | string[] | undefined): number | null {
  const value = (Array.isArray(raw) ? raw[0] : raw) ?? '';
  return /^\d{1,3}$/.test(value) ? Number(value) : null;
}

export function slugFromRouteId(raw: string | string[] | undefined): string {
  const value = (Array.isArray(raw) ? raw[0] : raw) ?? '';
  const dash = value.indexOf('-');
  return dash === -1 ? '' : value.slice(dash + 1);
}
