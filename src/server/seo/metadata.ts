import type {Metadata} from 'expo-router/server';
import {APP_NAME, SITE_ORIGIN} from '@/core/config/app';
import {OG_IMAGE_URL, showDocumentTitle, titleDocumentTitle} from '@/core/config/seo';
import {isSafeImageUrl} from '@/core/domain/artwork';
import type {MovieTitle, ShowDetails} from '@/core/domain/catalog';
import {slugify} from '@/core/domain/slug';

export const DESCRIPTION_LIMIT = 155;
export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
export const NOINDEX: NonNullable<Metadata['robots']> = {index: false, follow: false};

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

export function moviePath(id: number, slug: string): string {
  const clean = slugify(slug);
  return clean ? `/title/movie/${id}-${clean}` : `/title/movie/${id}`;
}

export function showPath(id: number): string {
  return `/title/tv/${id}`;
}

export function canonicalMoviePath(title: Pick<MovieTitle, 'id' | 'slug'>): string {
  return moviePath(title.id, title.slug);
}

export function seoImage(path: string | null, size: TmdbImageSize): string | null {
  if (path === null) return null;
  if (IMAGE_PATH.test(path)) return `${TMDB_IMAGE_BASE}/${size}${path}`;
  return isSafeImageUrl(path) ? path : null;
}

export function movieShareImage(title: Pick<MovieTitle, 'posterLargePath' | 'posterPath' | 'backdropPath'>): string {
  return seoImage(title.posterLargePath, 'w780') ?? seoImage(title.posterPath, 'w780') ?? seoImage(title.backdropPath, 'w1280') ?? OG_IMAGE_URL;
}

function pageMetadata(input: {title: string; description: string; path: string; type: string; image: string}): Metadata {
  const canonical = `${SITE_ORIGIN}${input.path}`;
  return {
    title: input.title,
    description: input.description,
    robots: NOINDEX,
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

export function titleDescription(title: Pick<MovieTitle, 'title' | 'overview'>): string {
  const overview = title.overview.trim();
  return overview ? cutDescription(overview) : `Watch the ${title.title} trailer, see the cast and find where to stream it.`;
}

export function moviePageMetadata(title: MovieTitle): Metadata {
  return pageMetadata({
    title: titleDocumentTitle({type: 'movie', title: title.title, year: title.year}),
    description: titleDescription(title),
    path: canonicalMoviePath(title),
    type: 'video.movie',
    image: movieShareImage(title),
  });
}

export function showPageMetadata(id: number, show: ShowDetails | null): Metadata {
  const name = show?.title ?? null;
  return {
    title: showDocumentTitle(name),
    description: name === null ? 'See the latest episodes and where to watch this show.' : `See the latest episodes of ${name} and where to watch it.`,
    robots: NOINDEX,
    alternates: {canonical: `${SITE_ORIGIN}${showPath(id)}`},
  };
}
