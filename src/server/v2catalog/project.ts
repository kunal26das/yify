import type {
  CatalogCastMember,
  CatalogHeroItem,
  EpisodeRelease,
  MovieGenre,
  MovieSummary,
  MovieTitle,
  Release,
  ShowDetails,
  ShowSeasonSummary,
  ShowSummary,
} from '@/core/domain/catalog';
import type {TitleArtwork} from '@/core/domain/api';
import {genreForName} from '@/core/domain/catalog';
import type {TitleFacts} from '@/core/domain/insights';
import {MAX_TITLE_ID} from '@/core/domain/keys';
import {slugify} from '@/core/domain/slug';
import type {Video} from '@/core/domain/title';
import {projectCastMember, projectEpisode, projectMovie, projectMovieDetails, projectMovieFacts, projectShow, projectTorrent} from '@/server/catalog/projections';
import {cut} from '@/server/http/text';
import type {Movie, MovieDetails} from '@/server/sources/types/movie';
import type {Show, ShowEpisode} from '@/server/sources/types/show';

export const SUMMARY_OVERVIEW_MAX = 300;

const IMDB_TITLE = /^tt\d{7,10}$/;

function titleId(value: number): number | null {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_TITLE_ID ? value : null;
}

function yearOf(value: number): number | null {
  return Number.isInteger(value) && value >= 1000 && value <= 9999 ? value : null;
}

function ratingOf(value: number): number | null {
  return value > 0 && value <= 10 ? value : null;
}

function present(value: string | undefined): string | null {
  return value ? value : null;
}

export function imdbTitleId(value: string): string | null {
  return IMDB_TITLE.test(value) ? value : null;
}

function genresOf(names: readonly unknown[]): MovieGenre[] {
  const seen = new Set<string>();
  const genres: MovieGenre[] = [];
  for (const name of names) {
    if (typeof name !== 'string' || !name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    genres.push({name, slug: genreForName(name)});
  }
  return genres;
}

function trailerOf(code: string | undefined): Video | null {
  return code ? {key: code, type: 'Trailer', name: 'Trailer', official: false, language: null, publishedAt: null} : null;
}

export function showImdbId(id: number): string {
  return `tt${String(id).padStart(7, '0')}`;
}

export function movieSummary(movie: Movie): MovieSummary | null {
  const projected = projectMovie(movie);
  const id = titleId(projected.id);
  if (id === null || !projected.title) return null;
  return {
    key: `movie:${id}`,
    type: 'movie',
    id,
    slug: slugify(projected.title),
    title: projected.title,
    originalTitle: projected.title,
    year: yearOf(projected.year),
    releaseDate: null,
    overview: cut(projected.summary, SUMMARY_OVERVIEW_MAX),
    posterPath: projected.posterUrls[0] ?? null,
    backdropPath: projected.backgroundImageUrl ?? null,
    rating: ratingOf(projected.rating),
    voteCount: null,
    genres: genresOf(projected.genres),
    originalLanguage: projected.language,
  };
}

export function movieSummaries(movies: readonly Movie[]): MovieSummary[] {
  const seen = new Set<number>();
  const summaries: MovieSummary[] = [];
  for (const movie of movies) {
    const summary = movieSummary(movie);
    if (summary === null || seen.has(summary.id)) continue;
    seen.add(summary.id);
    summaries.push(summary);
  }
  return summaries;
}

export function heroItem(movie: Movie, summary: MovieSummary): CatalogHeroItem {
  return {...summary, trailer: trailerOf(projectMovie(movie).ytTrailerCode)};
}

export const CAST_MAX = 100;
export const RELEASES_MAX = 30;

function castOf(details: MovieDetails): CatalogCastMember[] {
  return details.cast.slice(0, CAST_MAX).map(projectCastMember)
    .filter((member) => member.name)
    .map((member) => ({name: member.name, character: member.character, profilePath: member.imageUrl ?? null}));
}

export function movieTitle(details: MovieDetails, suggestions: readonly Movie[]): MovieTitle | null {
  const summary = movieSummary(details);
  if (summary === null) return null;
  const projected = projectMovieDetails(details, {includeTorrentMetadata: true});
  return {
    ...summary,
    overview: projected.descriptionFull || projected.descriptionIntro || projected.summary,
    posterLargePath: projected.posterUrls[projected.posterUrls.length - 1] ?? null,
    runtimeMinutes: projected.runtimeMinutes > 0 ? projected.runtimeMinutes : null,
    certification: present(projected.mpaRating),
    imdbId: imdbTitleId(projected.imdbCode),
    downloadCount: projected.downloadCount ?? null,
    trailer: trailerOf(projected.ytTrailerCode),
    screenshots: projected.screenshotUrls,
    cast: castOf(details),
    recommendations: movieSummaries(suggestions),
  };
}

export function movieFacts(details: MovieDetails): TitleFacts | null {
  const projected = projectMovieFacts(details);
  if (titleId(projected.id) === null || !projected.title) return null;
  return {
    runtimeMinutes: projected.runtimeMinutes > 0 ? projected.runtimeMinutes : null,
    genres: genresOf(projected.genres).map((genre) => genre.name),
  };
}

export function releasesOf(details: MovieDetails): Release[] {
  return details.torrents.slice(0, RELEASES_MAX).map(projectTorrent).map((release) => ({
    quality: release.quality,
    type: release.type,
    codec: release.videoCodec,
    bitDepth: release.bitDepth,
    audioChannels: release.audioChannels,
    size: release.size,
    seeds: release.seeds,
    peers: release.peers,
  }));
}

export function episodeRelease(episode: ShowEpisode): EpisodeRelease {
  const projected = projectEpisode(episode, {includeTorrentMetadata: true});
  return {
    id: projected.id,
    season: projected.season,
    episode: projected.episode,
    name: projected.title,
    sizeBytes: projected.sizeBytes ?? 0,
    seeds: projected.seeds ?? 0,
    peers: projected.peers ?? 0,
    releasedAt: projected.releasedAt,
  };
}

export function showSummary(show: Show): ShowSummary | null {
  const projected = projectShow(show, {includeTorrentMetadata: true});
  const id = projected.imdbId ? titleId(Number(projected.imdbId)) : null;
  if (id === null) return null;
  return {
    key: `tv:${id}`,
    type: 'tv',
    id,
    imdbId: showImdbId(id),
    slug: slugify(projected.title),
    title: projected.title,
    episodeCount: projected.episodeCount,
    latestEpisode: episodeRelease(show.latestEpisode),
    updatedAt: projected.updatedAt,
    thumbnailPath: projected.thumbnailUrl ?? null,
  };
}

export function showWithArtwork(show: ShowSummary, artwork: TitleArtwork): ShowSummary {
  const thumbnailPath = artwork.posterPath ?? artwork.backdropPath;
  if (thumbnailPath === null) return show;
  const title = artwork.title || show.title;
  return {...show, title, slug: slugify(title), thumbnailPath};
}

export function showSummaries(shows: readonly Show[]): ShowSummary[] {
  const seen = new Set<number>();
  const summaries: ShowSummary[] = [];
  for (const show of shows) {
    const summary = showSummary(show);
    if (summary === null || seen.has(summary.id)) continue;
    seen.add(summary.id);
    summaries.push(summary);
  }
  return summaries;
}

export function seasonsOf(episodes: readonly ShowEpisode[]): ShowSeasonSummary[] {
  const counts = new Map<number, number>();
  for (const episode of episodes) counts.set(episode.season, (counts.get(episode.season) ?? 0) + 1);
  return [...counts.entries()]
    .map(([season, releaseCount]) => ({season, releaseCount}))
    .sort((a, b) => b.season - a.season);
}

export function showDetails(id: number, show: Show | null, episodes: readonly ShowEpisode[] | null): ShowDetails {
  const projected = show === null ? null : projectShow(show, {includeTorrentMetadata: true});
  const title = projected?.title || null;
  return {
    key: `tv:${id}`,
    type: 'tv',
    id,
    imdbId: showImdbId(id),
    slug: title === null ? '' : slugify(title),
    title,
    thumbnailPath: projected?.thumbnailUrl ?? null,
    updatedAt: projected?.updatedAt ?? null,
    latestEpisode: show === null ? null : episodeRelease(show.latestEpisode),
    releaseStatus: episodes === null ? 'unavailable' : 'available',
    releaseCount: episodes?.length ?? 0,
    seasons: episodes === null ? [] : seasonsOf(episodes),
  };
}
