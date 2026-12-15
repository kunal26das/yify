import {APP_NAME} from '@/core/config/app';

export const HOME_COPY = {
  screenTitle: 'Home',
  featuredEyebrow: 'Featured today',
  playTrailer: 'Play trailer',
  watchlist: 'Watchlist',
  onWatchlist: 'On watchlist',
  addedToWatchlist: 'Added to Watchlist',
  removedFromWatchlist: 'Removed from Watchlist',
  watchlistFull: 'Your watchlist is full (2,000 titles). Remove some titles to add more.',
  servicesPrompt: 'Pick your streaming services to personalize this',
  popularToggle: 'Show popular movies or TV',
  popularMovies: 'Movies',
  popularTv: 'TV',
  tvMeta: 'TV',
  errorTitle: "Couldn't load Home",
  errorBody: 'Check your connection and try again.',
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
  refreshFailed: "Couldn't refresh. Showing saved results.",
  retry: 'Try again',
} as const;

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

export function servicesSubtitle(names: readonly string[], total: number): string | null {
  if (total <= 0 || names.length === 0) return null;
  if (names.length === total && total <= 3) {
    if (total === 1) return `From ${names[0]}`;
    return `From ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  const shown = names.slice(0, 2);
  return `From ${shown.join(', ')} and ${total - shown.length} more`;
}
