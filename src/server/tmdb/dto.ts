export type TmdbRecord = Record<string, unknown>;

export interface TmdbListDto {
  page: unknown;
  total_pages: unknown;
  total_results: unknown;
  results: unknown[];
}

export interface TmdbProviderDto {
  provider_id: number;
  provider_name: string;
  logo_path?: unknown;
  display_priority?: unknown;
  display_priorities?: unknown;
}

export interface TmdbRegionDto {
  iso_3166_1: string;
  english_name: string;
}

export interface TmdbFindDto {
  movie_results: TmdbRecord[];
  tv_results: TmdbRecord[];
}

export interface TmdbWatchProvidersDto {
  results: Record<string, TmdbRecord>;
}

export class TmdbShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TmdbShapeError';
  }
}

export function record(value: unknown): TmdbRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as TmdbRecord) : null;
}

function responseRecord(value: unknown): TmdbRecord {
  const found = record(value);
  if (found === null || found.success === false) throw new TmdbShapeError('Invalid TMDB response');
  return found;
}

function positiveId(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function decodeEntity(value: unknown): TmdbRecord {
  const entity = responseRecord(value);
  if (!positiveId(entity.id)) throw new TmdbShapeError('Invalid TMDB entity');
  return entity;
}

export function decodeList(value: unknown): TmdbListDto {
  const response = responseRecord(value);
  if (!Array.isArray(response.results)) throw new TmdbShapeError('Invalid TMDB results');
  return {page: response.page, total_pages: response.total_pages, total_results: response.total_results, results: response.results};
}

export function decodeVideos(value: unknown): {results: unknown[]} {
  return {results: decodeList(value).results};
}

export function isProvider(value: unknown): value is TmdbProviderDto {
  const provider = record(value);
  return provider !== null && positiveId(provider.provider_id)
    && typeof provider.provider_name === 'string' && provider.provider_name.trim().length > 0;
}

export function decodeProviderList(value: unknown): {results: TmdbProviderDto[]} {
  const response = decodeList(value);
  const results = response.results.filter(isProvider);
  if (response.results.length > 0 && results.length === 0) throw new TmdbShapeError('Invalid TMDB services');
  return {results};
}

export function decodeRegions(value: unknown): {results: TmdbRegionDto[]} {
  const response = decodeList(value);
  const results = response.results.filter((region): region is TmdbRegionDto => {
    const entry = record(region);
    return entry !== null && typeof entry.iso_3166_1 === 'string' && /^[A-Z]{2}$/.test(entry.iso_3166_1)
      && typeof entry.english_name === 'string' && entry.english_name.trim().length > 0;
  });
  if (response.results.length > 0 && results.length === 0) throw new TmdbShapeError('Invalid TMDB regions');
  return {results};
}

export function decodeFind(value: unknown): TmdbFindDto {
  const response = responseRecord(value);
  if (!Array.isArray(response.movie_results) && !Array.isArray(response.tv_results)) throw new TmdbShapeError('Invalid TMDB title results');
  const lists: TmdbRecord[][] = [];
  for (const list of [response.movie_results, response.tv_results]) {
    if (list === undefined) {
      lists.push([]);
      continue;
    }
    if (!Array.isArray(list)) throw new TmdbShapeError('Invalid TMDB title results');
    const titles: TmdbRecord[] = [];
    for (const item of list) {
      const title = record(item);
      if (title === null || !positiveId(title.id)
        || (title.title !== undefined && typeof title.title !== 'string')
        || (title.name !== undefined && typeof title.name !== 'string')) throw new TmdbShapeError('Invalid TMDB title results');
      titles.push(title);
    }
    lists.push(titles);
  }
  return {movie_results: lists[0], tv_results: lists[1]};
}

export function decodeWatchProviders(value: unknown): TmdbWatchProvidersDto {
  const response = responseRecord(value);
  const regions = responseRecord(response.results);
  const results: Record<string, TmdbRecord> = {};
  for (const [code, entry] of Object.entries(regions)) {
    const region = responseRecord(entry);
    for (const offer of ['flatrate', 'free', 'ads', 'rent', 'buy']) {
      const providers = region[offer];
      if (providers !== undefined && (!Array.isArray(providers)
        || (providers.length > 0 && !providers.some(isProvider)))) throw new TmdbShapeError('Invalid TMDB providers');
    }
    results[code] = region;
  }
  return {results};
}

export function decodeGenres(value: unknown): {genres: TmdbRecord[]} {
  const response = responseRecord(value);
  if (!Array.isArray(response.genres)) throw new TmdbShapeError('Invalid TMDB genres');
  return {genres: response.genres.map(record).filter((genre): genre is TmdbRecord => genre !== null)};
}

export function decodeSeason(value: unknown): TmdbRecord {
  const season = responseRecord(value);
  if (typeof season.season_number !== 'number' || !Number.isSafeInteger(season.season_number) || season.season_number < 0) {
    throw new TmdbShapeError('Invalid TMDB season');
  }
  if (season.episodes !== undefined && !Array.isArray(season.episodes)) throw new TmdbShapeError('Invalid TMDB episodes');
  return season;
}

export function decodeConfiguration(value: unknown): TmdbRecord {
  const configuration = responseRecord(value);
  if (record(configuration.images) === null) throw new TmdbShapeError('Invalid TMDB configuration');
  return configuration;
}
