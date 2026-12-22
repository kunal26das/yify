import {SITE_ORIGIN} from '@/core/config/app';
import type {PersonDetails} from '@/core/domain/person';
import type {CastCredit, TitleDetails, Video} from '@/core/domain/title';
import {canonicalPersonPath, canonicalTitlePath, personPath, tmdbImage} from './metadata';

export const ACTOR_LIMIT = 5;

type JsonLdValue = string | number | JsonLdValue[] | {[key: string]: JsonLdValue | undefined};
type JsonLdObject = {[key: string]: JsonLdValue | undefined};

const YOUTUBE_KEY = /^[A-Za-z0-9_-]{11}$/;
const IMDB_PERSON = /^nm\d{1,10}$/;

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

function trailerObject(trailer: Video | null): JsonLdObject | undefined {
  if (trailer === null || !YOUTUBE_KEY.test(trailer.key) || text(trailer.publishedAt) === undefined) return undefined;
  return {
    '@type': 'VideoObject',
    'name': trailer.name,
    'embedUrl': `https://www.youtube-nocookie.com/embed/${trailer.key}`,
    'thumbnailUrl': `https://i.ytimg.com/vi/${trailer.key}/hqdefault.jpg`,
    'uploadDate': trailer.publishedAt ?? undefined,
  };
}

function actors(cast: readonly CastCredit[]): JsonLdObject[] | undefined {
  return list(cast.slice(0, ACTOR_LIMIT).map((credit) => ({
    '@type': 'Person',
    'name': credit.name,
    'url': credit.personId === null ? undefined : `${SITE_ORIGIN}${personPath(credit.personId, credit.slug)}`,
  })));
}

function titleImage(title: TitleDetails): string | undefined {
  return tmdbImage(title.posterPath, 'w780') ?? tmdbImage(title.backdropPath, 'w1280') ?? undefined;
}

export function titleJsonLdObject(title: TitleDetails): JsonLdObject {
  const common: JsonLdObject = {
    '@context': 'https://schema.org',
    '@type': title.type === 'tv' ? 'TVSeries' : 'Movie',
    'name': title.title,
    'url': `${SITE_ORIGIN}${canonicalTitlePath(title)}`,
    'image': titleImage(title),
  };
  const genre = list(title.genres.map((item) => item.name));
  const trailer = trailerObject(title.trailer);
  if (title.type === 'tv') {
    return {
      ...common,
      'description': text(title.overview),
      'startDate': text(title.releaseDate),
      'numberOfSeasons': title.numberOfSeasons > 0 ? title.numberOfSeasons : undefined,
      genre,
      'actor': actors(title.cast),
      trailer,
    };
  }
  const directors = [...new Set(title.crew.filter((credit) => credit.job === 'Director').map((credit) => credit.name))];
  return {
    ...common,
    'datePublished': text(title.releaseDate),
    'description': text(title.overview),
    'duration': isoDuration(title.runtimeMinutes),
    genre,
    'director': list(directors.map((name) => ({'@type': 'Person', name}))),
    'actor': actors(title.cast),
    trailer,
  };
}

export function personJsonLdObject(person: PersonDetails): JsonLdObject {
  const imdb = person.imdbId !== null && IMDB_PERSON.test(person.imdbId) ? `https://www.imdb.com/name/${person.imdbId}/` : null;
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    'name': person.name,
    'url': `${SITE_ORIGIN}${canonicalPersonPath(person)}`,
    'image': tmdbImage(person.profilePath, 'h632') ?? undefined,
    'birthDate': text(person.birthday),
    'deathDate': text(person.deathday),
    'birthPlace': text(person.placeOfBirth),
    'sameAs': imdb === null ? undefined : [imdb],
  };
}

export function titleJsonLd(title: TitleDetails): string {
  return serializeJsonLd(titleJsonLdObject(title));
}

export function personJsonLd(person: PersonDetails): string {
  return serializeJsonLd(personJsonLdObject(person));
}
