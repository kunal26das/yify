import type {ShowSummary, ShowsResponse} from '@/core/domain/catalog';
import {episodeCode} from './titleModel';

export const SHOWS_COPY = {
  screen: 'Shows',
  unavailableTitle: 'Shows couldn’t load',
  unavailableBody: 'Series browsing is temporarily unavailable. Try again to reconnect.',
  emptyTitle: 'No series listed yet',
  emptyBody: 'The catalog returned no series. Check again for new listings.',
  retry: 'Try again',
  browseMovies: 'Browse movies',
  newReleases: 'New releases',
} as const;

export const MAX_EMPTY_PAGES = 12;

export interface ShowsPages {
  shows: readonly ShowSummary[];
  emptyTail: number;
}

export function latestEpisodeLabel(show: Pick<ShowSummary, 'latestEpisode'>): string {
  const {season, episode} = show.latestEpisode;
  if (season === 0 && episode === 0) return SHOWS_COPY.newReleases;
  return `Latest ${episodeCode(show.latestEpisode)}`;
}

export function showsPages(pages: readonly ShowsResponse[] | undefined): ShowsPages {
  const seen = new Set<string>();
  const shows: ShowSummary[] = [];
  let emptyTail = 0;
  for (const page of pages ?? []) {
    let fresh = 0;
    for (const show of page.results) {
      if (seen.has(show.imdbId)) continue;
      seen.add(show.imdbId);
      shows.push(show);
      fresh += 1;
    }
    emptyTail = fresh === 0 ? emptyTail + 1 : 0;
  }
  return {shows, emptyTail};
}

export function skipsEmptyPage(pages: ShowsPages, hasNextPage: boolean): boolean {
  return hasNextPage && pages.emptyTail > 0 && pages.emptyTail <= MAX_EMPTY_PAGES;
}

export function hasMoreShows(pages: ShowsPages, hasNextPage: boolean): boolean {
  return hasNextPage && pages.emptyTail <= MAX_EMPTY_PAGES;
}

export function seenShowIds(shows: readonly ShowSummary[], seen: ReadonlySet<string>): string[] {
  return shows.filter((show) => seen.has(show.key)).map((show) => show.imdbId);
}

export function withSeen(current: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> {
  if (keys.every((key) => current.has(key))) return current;
  return new Set([...current, ...keys]);
}
