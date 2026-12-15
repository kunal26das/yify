import type {Metadata} from 'expo-router/server';
import {APP_NAME, SITE_ORIGIN} from '@/core/config/app';
import {isIndexableHost, OG_IMAGE_URL, personDocumentTitle, titleDocumentTitle} from '@/core/config/seo';
import type {MediaType} from '@/core/domain/keys';
import type {PersonDetails} from '@/core/domain/person';
import {slugify} from '@/core/domain/slug';
import type {TitleDetails} from '@/core/domain/title';

export const DESCRIPTION_LIMIT = 155;
export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

const IMAGE_PATH = /^\/[A-Za-z0-9_-]{6,80}\.(?:jpg|jpeg|png)$/;
const ELLIPSIS = '…';

export type TmdbImageSize = 'w780' | 'w1280' | 'h632';

export function cutDescription(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const characters = Array.from(clean);
  if (characters.length <= DESCRIPTION_LIMIT) return clean;
  const head = characters.slice(0, DESCRIPTION_LIMIT + 1).join('');
  const boundary = head.lastIndexOf(' ');
  const cut = boundary > 0 ? head.slice(0, boundary) : characters.slice(0, DESCRIPTION_LIMIT).join('');
  return `${cut.replace(/[\s,.;:!?–—-]+$/u, '')}${ELLIPSIS}`;
}

function pathSegment(id: number, slug: string): string {
  const clean = slugify(slug);
  return clean ? `${id}-${clean}` : String(id);
}

export function titlePath(type: MediaType, id: number, slug: string): string {
  return `/title/${type}/${pathSegment(id, slug)}`;
}

export function personPath(id: number, slug: string): string {
  return `/person/${pathSegment(id, slug)}`;
}

export function canonicalTitlePath(title: Pick<TitleDetails, 'type' | 'id' | 'slug'>): string {
  return titlePath(title.type, title.id, title.slug);
}

export function canonicalPersonPath(person: Pick<PersonDetails, 'id' | 'slug'>): string {
  return personPath(person.id, person.slug);
}

export function tmdbImage(path: string | null, size: TmdbImageSize): string | null {
  return path !== null && IMAGE_PATH.test(path) ? `${TMDB_IMAGE_BASE}/${size}${path}` : null;
}

export function titleShareImage(title: Pick<TitleDetails, 'backdropPath' | 'posterPath'>): string {
  return tmdbImage(title.backdropPath, 'w1280') ?? tmdbImage(title.posterPath, 'w780') ?? OG_IMAGE_URL;
}

export function personShareImage(person: Pick<PersonDetails, 'profilePath'>): string {
  return tmdbImage(person.profilePath, 'h632') ?? OG_IMAGE_URL;
}

export function hostRobots(host: string): Pick<Metadata, 'robots'> {
  return isIndexableHost(host) ? {} : {robots: {index: false, follow: false}};
}

function pageMetadata(input: {title: string; description: string; path: string; type: string; image: string; host: string}): Metadata {
  const canonical = `${SITE_ORIGIN}${input.path}`;
  return {
    title: input.title,
    description: input.description,
    ...hostRobots(input.host),
    alternates: {canonical},
    openGraph: {
      title: input.title,
      description: input.description,
      url: canonical,
      siteName: APP_NAME,
      type: input.type,
      images: [{url: input.image}],
    },
    twitter: {card: 'summary_large_image', title: input.title, description: input.description, images: [input.image]},
  };
}

export function titleDescription(title: Pick<TitleDetails, 'title' | 'overview'>): string {
  const overview = title.overview.trim();
  return overview ? cutDescription(overview) : `Watch the ${title.title} trailer, see the cast and find where to stream it.`;
}

export function personDescription(person: Pick<PersonDetails, 'name' | 'biography'>): string {
  const biography = person.biography.trim();
  return biography ? cutDescription(biography) : `See ${person.name}'s movies and TV shows, with trailers and where to watch.`;
}

export function titlePageMetadata(title: TitleDetails, host: string): Metadata {
  return pageMetadata({
    title: titleDocumentTitle({type: title.type, title: title.title, year: title.year}),
    description: titleDescription(title),
    path: canonicalTitlePath(title),
    type: title.type === 'tv' ? 'video.tv_show' : 'video.movie',
    image: titleShareImage(title),
    host,
  });
}

export function personPageMetadata(person: PersonDetails, host: string): Metadata {
  return pageMetadata({
    title: personDocumentTitle(person.name),
    description: personDescription(person),
    path: canonicalPersonPath(person),
    type: 'profile',
    image: personShareImage(person),
    host,
  });
}
