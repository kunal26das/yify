import {SITE_ORIGIN} from '@/core/config/app';
import type {CatalogCastMember, MovieTitle} from '@/core/domain/catalog';
import type {Video} from '@/core/domain/title';
import {canonicalMoviePath, seoImage} from './metadata';

export const ACTOR_LIMIT = 5;

type JsonLdValue = string | number | JsonLdValue[] | {[key: string]: JsonLdValue | undefined};
type JsonLdObject = {[key: string]: JsonLdValue | undefined};

const YOUTUBE_KEY = /^[A-Za-z0-9_-]{11}$/;

export function serializeJsonLd(value: JsonLdObject): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function isoDuration(minutes: number | null): string | undefined {
  if (minutes === null || !Number.isInteger(minutes) || minutes <= 0) return undefined;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `PT${hours > 0 ? `${hours}H` : ''}${rest > 0 ? `${rest}M` : ''}`;
}

function text(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function list<T extends JsonLdValue>(values: T[]): T[] | undefined {
  return values.length > 0 ? values : undefined;
}

function trailerObject(trailer: Video | null, title: string): JsonLdObject | undefined {
  const uploadDate = text(trailer?.publishedAt);
  if (trailer === null || !YOUTUBE_KEY.test(trailer.key) || uploadDate === undefined) return undefined;
  return {
    '@type': 'VideoObject',
    'name': text(trailer.name) ?? `${title} trailer`,
    'embedUrl': `https://www.youtube-nocookie.com/embed/${trailer.key}`,
    'thumbnailUrl': `https://i.ytimg.com/vi/${trailer.key}/hqdefault.jpg`,
    uploadDate,
  };
}

function actors(cast: readonly CatalogCastMember[]): JsonLdObject[] | undefined {
  return list(cast.slice(0, ACTOR_LIMIT).map((member) => ({'@type': 'Person', 'name': member.name})));
}

function movieImage(title: MovieTitle): string | undefined {
  return seoImage(title.posterLargePath, 'w780') ?? seoImage(title.posterPath, 'w780') ?? seoImage(title.backdropPath, 'w1280') ?? undefined;
}

export function movieJsonLdObject(title: MovieTitle): JsonLdObject {
  const image = movieImage(title);
  return {
    '@context': 'https://schema.org',
    '@type': 'Movie',
    'name': title.title,
    'url': `${SITE_ORIGIN}${canonicalMoviePath(title)}`,
    image,
    'datePublished': title.year === null ? undefined : String(title.year),
    'description': text(title.overview),
    'duration': isoDuration(title.runtimeMinutes),
    'contentRating': text(title.certification),
    'genre': list(title.genres.map((genre) => genre.name)),
    'actor': actors(title.cast),
    'trailer': trailerObject(title.trailer, title.title),
  };
}

export function movieJsonLd(title: MovieTitle): string {
  return serializeJsonLd(movieJsonLdObject(title));
}
