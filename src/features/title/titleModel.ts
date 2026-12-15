import {APP_NAME} from '@/core/config/app';
import type {MediaType, PersonKey} from '@/core/domain/keys';
import type {TitleSnapshot} from '@/core/domain/library';
import type {OfferType, Provider, RegionAvailability} from '@/core/domain/providers';
import {OFFER_TYPES} from '@/core/domain/providers';
import type {SeasonSummary, TitleDetails, TitleSummary} from '@/core/domain/title';
import type {ProviderMonetization} from '@/core/platform/telemetry/events';
import {formatRuntime, yearSpan} from '@/core/ui/format';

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

export interface PersonLink {
  key: PersonKey;
  slug: string;
  name: string;
}

export interface SeasonCard {
  seasonNumber: number;
  label: string;
  meta: string;
  posterPath: string | null;
}

export interface TitleImage {
  path: string;
  kind: 'still' | 'poster' | 'backdrop';
}

export const TITLE_COPY = {
  play: 'Play trailer',
  watchlistOff: 'Watchlist',
  watchlistOn: 'On watchlist',
  watchedOff: 'Mark watched',
  watchedOn: 'Watched',
  list: 'Add to list',
  share: 'Share',
  where: 'Where to watch',
  yourServices: 'Your services',
  attribution: 'Streaming data from JustWatch',
  changeCountry: 'Change country',
  pickServices: 'Pick your services to see them first',
  streamingError: "Couldn't load streaming options.",
  overview: 'Overview',
  more: 'More',
  less: 'Less',
  cast: 'Cast',
  seasons: 'Seasons',
  specials: 'Specials',
  moreLikeThis: 'More like this',
  images: 'Images',
  details: 'Details',
  openOnTmdb: 'Open on TMDB',
  copyLink: 'Copy link',
  notFoundTitle: 'Title not found',
  notFoundBody: 'It may have been removed from TMDB.',
  goHome: 'Go to Home',
  pageError: "Couldn't load this title",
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
  shareFailed: "Couldn't share this link.",
  refreshFailed: "Couldn't refresh. Showing saved results.",
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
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
export const TMDB_ORIGIN = 'https://www.themoviedb.org';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const LANGUAGES: Readonly<Record<string, string>> = {
  ar: 'Arabic', bn: 'Bengali', cn: 'Cantonese', cs: 'Czech', da: 'Danish', de: 'German', el: 'Greek', en: 'English',
  es: 'Spanish', fa: 'Persian', fi: 'Finnish', fr: 'French', he: 'Hebrew', hi: 'Hindi', hu: 'Hungarian', id: 'Indonesian',
  it: 'Italian', ja: 'Japanese', kn: 'Kannada', ko: 'Korean', ml: 'Malayalam', mr: 'Marathi', nl: 'Dutch', no: 'Norwegian',
  pa: 'Punjabi', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sv: 'Swedish', ta: 'Tamil', te: 'Telugu',
  th: 'Thai', tl: 'Tagalog', tr: 'Turkish', uk: 'Ukrainian', ur: 'Urdu', vi: 'Vietnamese', xx: 'No language', zh: 'Mandarin',
};

function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined && value !== '';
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

export function formatDayMonth(value: string | null): string | null {
  const date = parseIsoDate(value);
  return date === null ? null : `${date.day} ${MONTHS[date.month - 1]}`;
}

export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function languageName(code: string): string {
  const clean = code.trim().toLowerCase();
  if (clean === '') return '';
  if (Object.hasOwn(LANGUAGES, clean)) return LANGUAGES[clean];
  const Names = (Intl as {DisplayNames?: typeof Intl.DisplayNames}).DisplayNames;
  if (typeof Names === 'function') {
    try {
      const name = new Names(['en'], {type: 'language'}).of(clean);
      if (name !== undefined && name !== clean) return name;
    } catch {
      return clean.toUpperCase();
    }
  }
  return clean.toUpperCase();
}

export function regionName(code: string, regions: readonly {code: string; name: string}[]): string {
  const known = regions.find((region) => region.code === code);
  if (known !== undefined) return known.name;
  const Names = (Intl as {DisplayNames?: typeof Intl.DisplayNames}).DisplayNames;
  if (typeof Names === 'function') {
    try {
      const name = new Names(['en'], {type: 'region'}).of(code);
      if (name !== undefined && name !== '') return name;
    } catch {
      return code;
    }
  }
  return code;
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

export function titleMeta(header: TitleSummary, details: TitleDetails | null): string {
  if (details === null) return header.year === null ? '' : String(header.year);
  if (details.type === 'movie') {
    return [details.year === null ? null : String(details.year), formatRuntime(details.runtimeMinutes), details.certification].filter(present).join(' · ');
  }
  const parts = [
    yearSpan(details.year, yearOf(details.lastAirDate)),
    details.numberOfSeasons > 0 ? countLabel(details.numberOfSeasons, 'season', 'seasons') : null,
    details.certification,
  ].filter(present);
  const next = details.nextEpisode;
  if (next !== null) {
    const day = formatDayMonth(next.airDate);
    parts.push(`Next: S${next.seasonNumber} E${next.episodeNumber}${day === null ? '' : ` · ${day}`}`);
  }
  return parts.join(' · ');
}

export function detailRows(details: TitleDetails): DetailRow[] {
  const rows: DetailRow[] = [];
  if (details.originalTitle !== '' && details.originalTitle !== details.title) rows.push({label: 'Original title', value: details.originalTitle});
  const language = languageName(details.originalLanguage);
  if (language !== '') rows.push({label: 'Original language', value: language});
  const date = formatDate(details.releaseDate);
  if (date !== null) rows.push({label: details.type === 'movie' ? 'Release date' : 'First aired', value: date});
  if (details.type === 'movie') {
    const runtime = formatRuntime(details.runtimeMinutes);
    if (runtime !== null) rows.push({label: 'Runtime', value: runtime});
  } else if (details.numberOfEpisodes > 0) {
    rows.push({label: 'Episodes', value: String(details.numberOfEpisodes)});
  }
  if (details.status !== '') rows.push({label: 'Status', value: details.status});
  return rows;
}

export function creditLine(details: TitleDetails): {label: string; people: PersonLink[]} | null {
  if (details.type === 'tv') {
    const people = details.createdBy.map((creator) => ({key: creator.personKey, slug: creator.name, name: creator.name}));
    return people.length > 0 ? {label: 'Created by', people} : null;
  }
  const seen = new Set<string>();
  const people: PersonLink[] = [];
  for (const credit of details.crew) {
    if (credit.job !== 'Director' || seen.has(credit.personKey)) continue;
    seen.add(credit.personKey);
    people.push({key: credit.personKey, slug: credit.slug, name: credit.name});
  }
  if (people.length === 0) return null;
  return {label: people.length === 1 ? 'Director' : 'Directors', people};
}

export function seasonLabel(seasonNumber: number): string {
  return seasonNumber === 0 ? TITLE_COPY.specials : `Season ${seasonNumber}`;
}

export function seasonCards(seasons: readonly SeasonSummary[]): SeasonCard[] {
  const ordered = [
    ...seasons.filter((season) => season.seasonNumber > 0).sort((a, b) => a.seasonNumber - b.seasonNumber),
    ...seasons.filter((season) => season.seasonNumber === 0),
  ];
  return ordered.map((season) => {
    const year = yearOf(season.airDate);
    const meta = [season.episodeCount > 0 ? countLabel(season.episodeCount, 'episode', 'episodes') : null, year === null ? null : String(year)].filter(present);
    return {seasonNumber: season.seasonNumber, label: seasonLabel(season.seasonNumber), meta: meta.join(' · '), posterPath: season.posterPath};
  });
}

export function titleImages(title: TitleSummary): TitleImage[] {
  return title.backdropPath === null ? [] : [{path: title.backdropPath, kind: 'backdrop'}];
}

export function shareMessage(title: string, year: number | null): string {
  return year === null ? `${title} on ${APP_NAME}` : `${title} (${year}) on ${APP_NAME}`;
}

export function tmdbUrl(type: MediaType, id: number): string {
  return `${TMDB_ORIGIN}/${type}/${id}`;
}

export function overviewLimit(windowClass: 'compact' | 'medium' | 'expanded' | null, lines: number): number {
  const perLine = windowClass === 'expanded' ? 90 : windowClass === 'medium' ? 70 : 40;
  return perLine * lines;
}
