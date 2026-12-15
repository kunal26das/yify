import type {ResolvedTitle} from '@/core/domain/api';
import type {MediaType, TitleKey} from '@/core/domain/keys';
import {MAX_TMDB_ID} from '@/core/domain/keys';
import type {PersonCredit, PersonDetails, PersonSummary} from '@/core/domain/person';
import type {CatalogProvider, OfferType, Provider, Region, RegionAvailability, RegionCode} from '@/core/domain/providers';
import type {Paged} from '@/core/domain/search';
import {slugify} from '@/core/domain/slug';
import type {
  CastCredit,
  CrewCredit,
  EpisodeSummary,
  Genre,
  MovieDetails,
  SeasonDetails,
  SeasonSummary,
  TitleDetails,
  TitleSummary,
  TvDetails,
  Video,
} from '@/core/domain/title';
import {cut, text} from '@/server/http/text';
import type {TmdbListDto, TmdbProviderDto, TmdbRecord, TmdbRegionDto} from './dto';
import {record} from './dto';

export const SUMMARY_OVERVIEW_MAX = 300;
export const DETAIL_TEXT_MAX = 5000;
export const EPISODE_OVERVIEW_MAX = 1000;
export const TITLE_MAX = 300;
export const CAST_MAX = 20;
export const CREW_MAX = 10;
export const RECOMMENDATIONS_MAX = 12;
export const EPISODES_MAX = 400;
export const PERSON_CREDITS_MAX = 200;
export const PERSON_KNOWN_FOR_MAX = 8;
export const SUMMARY_KNOWN_FOR_MAX = 3;
export const PROVIDERS_MAX = 300;
export const MAX_PAGES = 500;
export const CREW_JOBS: readonly string[] = ['Director', 'Creator', 'Screenplay', 'Writer', 'Novel', 'Original Music Composer', 'Director of Photography'];

const IMAGE_PATH = /^\/[A-Za-z0-9_-]{6,80}\.(jpg|jpeg|png|svg)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IMDB_TITLE = /^tt\d{7,10}$/;
const IMDB_PERSON = /^nm\d{7,10}$/;
const LANGUAGE = /^[a-z]{2,3}$/;
const OFFER_SOURCES: readonly (readonly [string, OfferType])[] = [['flatrate', 'stream'], ['free', 'free'], ['ads', 'ads'], ['rent', 'rent'], ['buy', 'buy']];
const RELEASE_TYPES = [3, 4, 5, 6, 2, 1];

interface PersonBase {
  personKey: `person:${number}`;
  personId: number;
  slug: string;
  name: string;
  profilePath: string | null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function records(value: unknown): TmdbRecord[] {
  return list(value).map(record).filter((item): item is TmdbRecord => item !== null);
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nonEmpty(value: unknown, maximum: number): string | null {
  const cleaned = text(value, maximum);
  return cleaned ? cleaned : null;
}

function byName(a: {name: string}, b: {name: string}): number {
  return a.name.localeCompare(b.name, 'en');
}

export function tmdbId(value: unknown): number | null {
  const id = positive(value);
  return id !== null && id <= MAX_TMDB_ID ? id : null;
}

export function imagePath(value: unknown): string | null {
  return typeof value === 'string' && IMAGE_PATH.test(value) ? value : null;
}

export function dateOf(value: unknown): string | null {
  return typeof value === 'string' && DATE.test(value) ? value : null;
}

export function yearOf(date: string | null): number | null {
  if (date === null) return null;
  const year = Number(date.slice(0, 4));
  return year >= 1000 && year <= 9999 ? year : null;
}

export function ratingOf(average: unknown, votes: unknown): number | null {
  const value = finite(average);
  if (value === null || count(votes) < 10 || value < 0 || value > 10) return null;
  return Math.round(value * 10) / 10;
}

export function titleText(raw: TmdbRecord, type: MediaType): string {
  const primary = text(type === 'movie' ? raw.title : raw.name, TITLE_MAX);
  return primary || text(type === 'movie' ? raw.original_title : raw.original_name, TITLE_MAX);
}

function genreIds(raw: TmdbRecord): number[] {
  const values = Array.isArray(raw.genre_ids) ? raw.genre_ids : records(raw.genres).map((genre) => genre.id);
  const ids: number[] = [];
  for (const value of values) {
    const id = tmdbId(value);
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function language(value: unknown): string {
  return typeof value === 'string' && LANGUAGE.test(value) ? value : '';
}

export function summary(raw: TmdbRecord, type: MediaType, overviewMax: number = SUMMARY_OVERVIEW_MAX): TitleSummary | null {
  if (raw.adult === true) return null;
  const id = tmdbId(raw.id);
  const title = titleText(raw, type);
  if (id === null || !title) return null;
  const releaseDate = dateOf(type === 'movie' ? raw.release_date : raw.first_air_date);
  return {
    key: `${type}:${id}`,
    type,
    id,
    slug: slugify(title),
    title,
    originalTitle: text(type === 'movie' ? raw.original_title : raw.original_name, TITLE_MAX) || title,
    year: yearOf(releaseDate),
    releaseDate,
    overview: cut(text(raw.overview), overviewMax),
    posterPath: imagePath(raw.poster_path),
    backdropPath: imagePath(raw.backdrop_path),
    rating: ratingOf(raw.vote_average, raw.vote_count),
    voteCount: count(raw.vote_count),
    genreIds: genreIds(raw),
    originalLanguage: language(raw.original_language),
  };
}

export function mediaTypeOf(raw: TmdbRecord, fallback: MediaType | null): MediaType | null {
  const type = raw.media_type ?? fallback;
  return type === 'movie' || type === 'tv' ? type : null;
}

export function summaries(results: unknown, fallback: MediaType | null, maximum: number): TitleSummary[] {
  const items: TitleSummary[] = [];
  const seen = new Set<string>();
  for (const raw of records(results)) {
    const type = mediaTypeOf(raw, fallback);
    const item = type === null ? null : summary(raw, type);
    if (item === null || seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
    if (items.length >= maximum) break;
  }
  return items;
}

export function page<T>(dto: TmdbListDto, results: T[], requested: number): Paged<T> {
  const current = positive(dto.page) ?? requested;
  return {
    page: Math.min(current, MAX_PAGES),
    totalPages: Math.min(count(dto.total_pages), MAX_PAGES),
    totalResults: count(dto.total_results),
    results,
  };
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

function personBase(raw: TmdbRecord): PersonBase | null {
  const id = tmdbId(raw.id);
  const name = text(raw.name, TITLE_MAX);
  if (id === null || !name) return null;
  return {personKey: `person:${id}`, personId: id, slug: slugify(name), name, profilePath: imagePath(raw.profile_path)};
}

export function castCredits(values: unknown, tv: boolean): CastCredit[] {
  const items: CastCredit[] = [];
  for (const raw of records(values)) {
    if (raw.adult === true) continue;
    const base = personBase(raw);
    if (base === null) continue;
    const character = tv ? text(records(raw.roles)[0]?.character, TITLE_MAX) : text(raw.character, TITLE_MAX);
    items.push({...base, character, episodeCount: tv ? count(raw.total_episode_count) : null});
    if (items.length >= CAST_MAX) break;
  }
  return items;
}

export function crewCredits(values: unknown, tv: boolean): CrewCredit[] {
  const entries: {priority: number; order: number; item: CrewCredit}[] = [];
  records(values).forEach((raw, order) => {
    if (raw.adult === true) return;
    const base = personBase(raw);
    if (base === null) return;
    const jobs = tv ? records(raw.jobs).map((job) => job.job) : [raw.job];
    const department = text(raw.department, 100);
    for (const job of jobs) {
      const priority = typeof job === 'string' ? CREW_JOBS.indexOf(job) : -1;
      if (priority < 0 || typeof job !== 'string') continue;
      entries.push({priority, order, item: {...base, job, department}});
    }
  });
  entries.sort((a, b) => a.priority - b.priority || a.order - b.order);
  const seen = new Set<string>();
  const items: CrewCredit[] = [];
  for (const {item} of entries) {
    const id = `${item.personId}:${item.job}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push(item);
    if (items.length >= CREW_MAX) break;
  }
  return items;
}

function certificationText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? text(value, 20) || null : null;
}

export function movieCertification(releaseDates: unknown, region: RegionCode | null): string | null {
  const results = records(record(releaseDates)?.results);
  const find = (code: string): string | null => {
    const entry = results.find((item) => item.iso_3166_1 === code);
    if (entry === undefined) return null;
    const dates = records(entry.release_dates);
    for (const type of RELEASE_TYPES) {
      for (const release of dates) {
        if (release.type !== type) continue;
        const certification = certificationText(release.certification);
        if (certification !== null) return certification;
      }
    }
    return null;
  };
  return (region === null ? null : find(region)) ?? find('US');
}

export function tvCertification(contentRatings: unknown, region: RegionCode | null): string | null {
  const results = records(record(contentRatings)?.results);
  const find = (code: string): string | null => certificationText(results.find((item) => item.iso_3166_1 === code)?.rating);
  return (region === null ? null : find(region)) ?? find('US');
}

export function runtimeOf(raw: TmdbRecord, type: MediaType): number | null {
  if (type === 'movie') return positive(raw.runtime);
  return positive(list(raw.episode_run_time)[0]) ?? positive(record(raw.last_episode_to_air)?.runtime);
}

function imdbTitle(value: unknown): string | null {
  return typeof value === 'string' && IMDB_TITLE.test(value) ? value : null;
}

function homepage(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 500) return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function titleGenres(values: unknown, type: MediaType): Genre[] {
  const genres: Genre[] = [];
  for (const raw of records(values)) {
    const id = tmdbId(raw.id);
    const name = text(raw.name, 100);
    if (id === null || !name || genres.some((genre) => genre.id === id)) continue;
    genres.push({id, name, types: [type]});
  }
  return genres;
}

function episodeSummary(value: unknown): EpisodeSummary | null {
  const raw = record(value);
  if (raw === null) return null;
  const seasonNumber = raw.season_number;
  const episodeNumber = raw.episode_number;
  if (typeof seasonNumber !== 'number' || !Number.isSafeInteger(seasonNumber) || seasonNumber < 0) return null;
  if (typeof episodeNumber !== 'number' || !Number.isSafeInteger(episodeNumber) || episodeNumber < 0) return null;
  return {seasonNumber, episodeNumber, name: text(raw.name, TITLE_MAX), airDate: dateOf(raw.air_date)};
}

function seasonSummaries(values: unknown): SeasonSummary[] {
  const seasons: SeasonSummary[] = [];
  for (const raw of records(values)) {
    const seasonNumber = raw.season_number;
    if (typeof seasonNumber !== 'number' || !Number.isSafeInteger(seasonNumber) || seasonNumber < 0) continue;
    seasons.push({
      seasonNumber,
      name: text(raw.name, TITLE_MAX),
      episodeCount: count(raw.episode_count),
      airDate: dateOf(raw.air_date),
      posterPath: imagePath(raw.poster_path),
    });
  }
  return seasons;
}

export function projectDetails(raw: TmdbRecord, type: MediaType, region: RegionCode | null,
  picked: {videos: Video[]; trailer: Video | null}): TitleDetails | null {
  const base = summary(raw, type, DETAIL_TEXT_MAX);
  if (base === null) return null;
  const tv = type === 'tv';
  const credits = record(tv ? raw.aggregate_credits : raw.credits);
  const common = {
    ...base,
    tagline: text(raw.tagline, TITLE_MAX),
    genres: titleGenres(raw.genres, type),
    runtimeMinutes: runtimeOf(raw, type),
    certification: tv ? tvCertification(raw.content_ratings, region) : movieCertification(raw.release_dates, region),
    imdbId: imdbTitle(record(raw.external_ids)?.imdb_id ?? raw.imdb_id),
    status: text(raw.status, 100),
    homepage: homepage(raw.homepage),
    cast: castCredits(credits?.cast, tv),
    crew: crewCredits(credits?.crew, tv),
    videos: picked.videos,
    trailer: picked.trailer,
    recommendations: summaries(record(raw.recommendations)?.results, type, RECOMMENDATIONS_MAX),
    availability: availabilityFor(record(raw['watch/providers'])?.results, region),
  };
  if (!tv) {
    const collection = record(raw.belongs_to_collection);
    const collectionId = collection === null ? null : tmdbId(collection.id);
    const movie: MovieDetails = {
      ...common,
      type: 'movie',
      collection: collection !== null && collectionId !== null ? {id: collectionId, name: text(collection.name, TITLE_MAX)} : null,
    };
    return movie;
  }
  const show: TvDetails = {
    ...common,
    type: 'tv',
    seasons: seasonSummaries(raw.seasons),
    numberOfSeasons: count(raw.number_of_seasons),
    numberOfEpisodes: count(raw.number_of_episodes),
    inProduction: raw.in_production === true,
    lastAirDate: dateOf(raw.last_air_date),
    nextEpisode: episodeSummary(raw.next_episode_to_air),
    lastEpisode: episodeSummary(raw.last_episode_to_air),
    networks: records(raw.networks).flatMap((network) => {
      const id = tmdbId(network.id);
      const name = text(network.name, 200);
      return id === null || !name ? [] : [{id, name, logoPath: imagePath(network.logo_path)}];
    }),
    createdBy: records(raw.created_by).flatMap((creator) => {
      const id = tmdbId(creator.id);
      const name = text(creator.name, TITLE_MAX);
      return id === null || !name ? [] : [{personKey: `person:${id}` as const, name}];
    }),
  };
  return show;
}

export function projectSeason(raw: TmdbRecord, id: number): SeasonDetails {
  const episodes: SeasonDetails['episodes'] = [];
  for (const episode of records(raw.episodes)) {
    const episodeId = tmdbId(episode.id);
    if (episodeId === null) continue;
    episodes.push({
      id: episodeId,
      seasonNumber: count(episode.season_number),
      episodeNumber: count(episode.episode_number),
      name: text(episode.name, TITLE_MAX),
      overview: cut(text(episode.overview), EPISODE_OVERVIEW_MAX),
      airDate: dateOf(episode.air_date),
      runtimeMinutes: positive(episode.runtime),
      stillPath: imagePath(episode.still_path),
      rating: ratingOf(episode.vote_average, episode.vote_count),
    });
    if (episodes.length >= EPISODES_MAX) break;
  }
  return {
    key: `tv:${id}`,
    seasonNumber: count(raw.season_number),
    name: text(raw.name, TITLE_MAX),
    overview: cut(text(raw.overview), DETAIL_TEXT_MAX),
    airDate: dateOf(raw.air_date),
    posterPath: imagePath(raw.poster_path),
    episodes,
  };
}

export function personSummary(value: unknown): PersonSummary | null {
  const raw = record(value);
  if (raw === null || raw.adult === true) return null;
  const base = personBase(raw);
  if (base === null) return null;
  return {
    key: base.personKey,
    id: base.personId,
    slug: base.slug,
    name: base.name,
    profilePath: base.profilePath,
    knownForDepartment: nonEmpty(raw.known_for_department, 100),
    knownFor: summaries(raw.known_for, null, SUMMARY_KNOWN_FOR_MAX),
  };
}

interface CreditDraft {
  title: TitleSummary;
  characters: string[];
  jobs: string[];
  episodeCount: number | null;
  votes: number;
  cast: boolean;
  crew: boolean;
}

export function projectPerson(raw: TmdbRecord): PersonDetails | null {
  if (raw.adult === true) return null;
  const base = personBase(raw);
  if (base === null) return null;
  const drafts = new Map<TitleKey, CreditDraft>();
  const add = (entry: TmdbRecord, role: 'cast' | 'crew') => {
    const type = mediaTypeOf(entry, null);
    const title = type === null ? null : summary(entry, type);
    if (type === null || title === null) return;
    const draft = drafts.get(title.key) ?? {title, characters: [], jobs: [], episodeCount: null, votes: count(entry.vote_count), cast: false, crew: false};
    if (role === 'cast') {
      draft.cast = true;
      const character = text(entry.character, TITLE_MAX);
      if (character && !draft.characters.includes(character)) draft.characters.push(character);
      if (type === 'tv' && typeof entry.episode_count === 'number' && Number.isSafeInteger(entry.episode_count) && entry.episode_count >= 0) {
        draft.episodeCount = (draft.episodeCount ?? 0) + entry.episode_count;
      }
    } else {
      draft.crew = true;
      const job = text(entry.job, 100);
      if (job && !draft.jobs.includes(job)) draft.jobs.push(job);
    }
    drafts.set(title.key, draft);
  };
  const combined = record(raw.combined_credits);
  for (const entry of records(combined?.cast)) add(entry, 'cast');
  for (const entry of records(combined?.crew)) add(entry, 'crew');
  const all = [...drafts.values()];
  const department = nonEmpty(raw.known_for_department, 100);
  const side = all.filter((draft) => (department === 'Acting' ? draft.cast : draft.crew));
  const knownFor = [...side].sort((a, b) => b.votes - a.votes).slice(0, PERSON_KNOWN_FOR_MAX).map((draft) => draft.title);
  all.sort((a, b) => (b.title.year ?? -1) - (a.title.year ?? -1) || b.votes - a.votes);
  const imdbId = record(raw.external_ids)?.imdb_id;
  const credits: PersonCredit[] = all.slice(0, PERSON_CREDITS_MAX).map((draft) => ({
    title: draft.title,
    character: draft.characters.length > 0 ? draft.characters.join(' / ') : null,
    jobs: draft.jobs,
    episodeCount: draft.title.type === 'tv' ? draft.episodeCount : null,
  }));
  return {
    key: base.personKey,
    id: base.personId,
    slug: base.slug,
    name: base.name,
    biography: cut(text(raw.biography), DETAIL_TEXT_MAX),
    birthday: dateOf(raw.birthday),
    deathday: dateOf(raw.deathday),
    placeOfBirth: nonEmpty(raw.place_of_birth, TITLE_MAX),
    profilePath: base.profilePath,
    knownForDepartment: department,
    imdbId: typeof imdbId === 'string' && IMDB_PERSON.test(imdbId) ? imdbId : null,
    alsoKnownAs: list(raw.also_known_as).map((name) => text(name, TITLE_MAX)).filter(Boolean).slice(0, 20),
    knownFor,
    credits,
  };
}

export function projectGenres(movie: readonly TmdbRecord[], tv: readonly TmdbRecord[]): Genre[] {
  const merged = new Map<number, Genre>();
  for (const [type, genres] of [['movie', movie], ['tv', tv]] as const) {
    for (const raw of genres) {
      const id = tmdbId(raw.id);
      const name = text(raw.name, 100);
      if (id === null || !name) continue;
      const genre = merged.get(id) ?? {id, name, types: []};
      if (!genre.types.includes(type)) genre.types.push(type);
      merged.set(id, genre);
    }
  }
  return [...merged.values()].sort((a, b) => byName(a, b) || a.id - b.id);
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

export function resolvedTitle(title: TitleSummary, imdbId: string | null): ResolvedTitle {
  return {key: title.key, slug: title.slug, title: title.title, year: title.year, posterPath: title.posterPath, imdbId};
}

export function titlePath(key: TitleKey, slug: string): string {
  const [type, id] = key.split(':');
  return `/title/${type}/${id}${slug ? `-${slug}` : ''}`;
}
