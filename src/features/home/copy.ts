import {APP_NAME} from '@/core/config/app';

export const HOME_COPY = {
  screenTitle: 'Home',
  hero: 'Featured titles',
  playTrailer: 'Watch trailer',
  moreInfo: 'More info',
  previousTitle: 'Previous featured movie',
  nextTitle: 'Next featured movie',
  pause: 'Pause',
  play: 'Play',
  pauseLabel: 'Pause featured titles',
  playLabel: 'Play featured titles',
  addedToWatchlist: 'Added to Watchlist',
  removedFromWatchlist: 'Removed from Watchlist',
  watchlistFull: 'Your watchlist is full (2,000 titles). Remove some titles to add more.',
  errorTitle: "Couldn't load Home",
  errorBody: 'Check your connection and try again.',
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
  refreshFailed: "Couldn't refresh. Showing saved results.",
  retry: 'Try again',
  newReleases: 'New releases',
} as const;

export function episodeCaption(season: number, episode: number): string {
  if (season <= 0 && episode <= 0) return HOME_COPY.newReleases;
  return `Latest S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

export function heroSlideLabel(position: number, count: number): string {
  return `${position} of ${count}`;
}

export function heroThumbLabel(title: string): string {
  return `Featured: ${title}`;
}

export function heroWatchlistLabel(title: string, inWatchlist: boolean): string {
  return inWatchlist ? `Remove ${title} from Watchlist` : `Add ${title} to Watchlist`;
}

export type HomeNoticeKind = 'offline' | 'outage';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const UNITS: readonly {size: number; one: string; many: string}[] = [
  {size: YEAR, one: 'a year', many: 'years'},
  {size: MONTH, one: 'a month', many: 'months'},
  {size: WEEK, one: 'a week', many: 'weeks'},
  {size: HOUR, one: 'an hour', many: 'hours'},
  {size: MINUTE, one: 'a minute', many: 'minutes'},
];

export function relativeTime(then: number, now: number): string {
  const elapsed = Math.max(0, now - then);
  if (elapsed < MINUTE) return 'a moment ago';
  if (elapsed >= DAY && elapsed < 2 * DAY) return 'yesterday';
  if (elapsed >= 2 * DAY && elapsed < WEEK) return `${Math.floor(elapsed / DAY)} days ago`;
  const unit = UNITS.find((candidate) => elapsed >= candidate.size) ?? UNITS[UNITS.length - 1];
  const count = Math.floor(elapsed / unit.size);
  return count === 1 ? `${unit.one} ago` : `${count} ${unit.many} ago`;
}

export function homeNoticeMessage(kind: HomeNoticeKind, savedAt: number, now: number): string {
  const when = relativeTime(savedAt, now);
  if (kind === 'offline') return `You're offline. Showing picks from ${when}.`;
  return `${APP_NAME} can't reach its catalog right now. Showing picks from ${when}.`;
}
