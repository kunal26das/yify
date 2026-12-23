import type {MediaType} from '@/core/domain/keys';
import {APP_NAME, PLUS_NAME, SITE_ORIGIN} from './app';

export type StaticPage =
  | 'home' | 'search' | 'shows' | 'watchlist' | 'watched' | 'lists' | 'recent' | 'list' | 'you' | 'plus'
  | 'settings' | 'appearance' | 'browse' | 'notifications' | 'streaming' | 'privacy' | 'account' | 'about' | 'anime';

export interface PageMetadata {
  title: string;
  description?: string;
  robots?: {index: boolean; follow: boolean};
  alternates?: {canonical: string};
  openGraph?: {
    title?: string;
    description?: string;
    url?: string;
    siteName?: string;
    type?: string;
    images?: {url: string; width?: number; height?: number; alt?: string}[];
  };
  twitter?: {
    card?: 'summary' | 'summary_large_image';
    title?: string;
    description?: string;
    images?: string[];
  };
}

export interface TitleDocumentInput {
  type: MediaType;
  title: string;
  year: number | null;
}

export const SHOW_NOT_FOUND = {
  documentTitle: `Series — ${APP_NAME}`,
  heading: 'Series not found',
  body: 'This series is not listed in the catalog. Browse other shows or try again.',
  browse: 'Browse shows',
  retry: 'Try again',
} as const;

export const SHOW_UNAVAILABLE = {
  documentTitle: SHOW_NOT_FOUND.documentTitle,
  heading: 'Series information couldn’t load',
  body: 'We couldn’t check this series right now. Check your connection and try again.',
  browse: SHOW_NOT_FOUND.browse,
  retry: SHOW_NOT_FOUND.retry,
  retryLabel: 'Retry series information',
} as const;

export const MOVIE_NOT_FOUND = {
  documentTitle: APP_NAME,
  heading: "Couldn't load this movie",
  body: 'This movie is no longer available in the catalog.',
  retry: 'Try again',
  home: 'Go to Home',
} as const;

export const OG_IMAGE_URL = `${SITE_ORIGIN}/og-card.png`;
export const HOME_TITLE = `${APP_NAME} — find where to watch movies and TV`;
export const HOME_DESCRIPTION = 'Watch trailers, see where movies and TV shows are streaming in your country, and keep a watch diary.';

export const STATIC_PAGE_NAMES: Readonly<Record<Exclude<StaticPage, 'home'>, string>> = {
  search: 'Search',
  shows: 'Shows',
  watchlist: 'Watchlist',
  watched: 'Watched',
  lists: 'Lists',
  recent: 'Recently viewed',
  list: 'List',
  you: 'You',
  plus: PLUS_NAME,
  settings: 'Settings',
  appearance: 'Appearance',
  browse: 'Browse defaults',
  notifications: 'Notifications',
  streaming: 'Region and services',
  privacy: 'Privacy',
  account: 'Account',
  about: 'About',
  anime: 'Anime',
};

export function pageTitle(name: string): string {
  return `${name} | ${APP_NAME}`;
}

export function titleDocumentTitle(input: TitleDocumentInput): string {
  if (input.type === 'tv') {
    const series = input.year === null ? 'TV series' : `TV series ${input.year}`;
    return pageTitle(`${input.title} (${series}) — where to watch`);
  }
  const year = input.year === null ? '' : ` (${input.year})`;
  return pageTitle(`${input.title}${year} — trailer, cast & where to watch`);
}

export type TemplatePage = 'movie' | 'tv' | 'season' | 'legacy';

export const TEMPLATE_PAGE_NAMES: Readonly<Record<TemplatePage, string>> = {
  movie: 'Movie',
  tv: 'TV series',
  season: 'Season',
  legacy: 'Opening link',
};

export const SHARE_TITLE = `${APP_NAME} — Movie Discovery App for the Web`;
export const SHARE_DESCRIPTION = 'Discover popular and newly added movies, explore trailers and ratings, and find where to watch. Keep your favorites in a personal watchlist.';
export const SHARE_IMAGE = {url: OG_IMAGE_URL, width: 1200, height: 630, alt: `${APP_NAME} — movie discovery app`} as const;

export function templateMetadata(page: TemplatePage): PageMetadata {
  return {
    title: pageTitle(TEMPLATE_PAGE_NAMES[page]),
    description: SHARE_DESCRIPTION,
    robots: {index: false, follow: false},
    openGraph: {title: SHARE_TITLE, description: SHARE_DESCRIPTION, siteName: APP_NAME, type: 'website', images: [{...SHARE_IMAGE}]},
    twitter: {card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESCRIPTION, images: [OG_IMAGE_URL]},
  };
}

export function staticPageTitle(page: StaticPage): string {
  return page === 'home' ? HOME_TITLE : pageTitle(STATIC_PAGE_NAMES[page]);
}

const NOFOLLOW_PAGES: ReadonlySet<StaticPage> = new Set(['anime']);

export function staticMetadata(page: StaticPage): PageMetadata {
  if (page !== 'home') return {title: staticPageTitle(page), robots: {index: false, follow: !NOFOLLOW_PAGES.has(page)}};
  const canonical = `${SITE_ORIGIN}/`;
  return {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    alternates: {canonical},
    openGraph: {
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      url: canonical,
      siteName: APP_NAME,
      type: 'website',
      images: [{url: OG_IMAGE_URL}],
    },
    twitter: {card: 'summary_large_image', title: HOME_TITLE, description: HOME_DESCRIPTION, images: [OG_IMAGE_URL]},
  };
}
