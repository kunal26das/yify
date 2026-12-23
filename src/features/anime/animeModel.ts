import type {AnimeCategory, AnimeRelease} from '@/core/domain/catalog';

export type AnimeFilter = AnimeCategory | 'all';

export const ANIME_FILTERS: readonly {value: AnimeFilter; label: string}[] = [
  {value: 'all', label: 'All anime'},
  {value: 'english', label: 'English translated'},
  {value: 'non-english', label: 'Other translations'},
  {value: 'raw', label: 'Untranslated'},
  {value: 'music-video', label: 'Music videos'},
];

export const ANIME_RELEASE_LIMIT = 75;
export const ANIME_QUERY_MAX_LENGTH = 200;

export const ANIME_COPY = {
  title: 'Anime',
  search: 'Search anime releases',
  categories: 'Anime categories',
  refresh: 'Refresh anime releases',
  recent: 'Recent releases',
  recentBody: 'The latest anime releases',
  results: 'Search results',
  refreshFailed: 'Couldn’t refresh. Showing the last loaded releases.',
  retry: 'Retry',
  loading: 'Loading releases…',
  unavailable: 'Anime releases couldn’t load',
  unavailableBody: 'The release feed is unavailable right now. Try again.',
  tryAgain: 'Try again',
  empty: 'No matching releases',
  emptySearch: 'Try another title or choose a different category.',
  emptyFeed: 'Try a different category or check again for new releases.',
  checking: 'Checking subscription',
  accessUnavailable: 'Couldn’t verify your subscription',
  accessUnavailableBody: 'Please try again in a moment.',
} as const;

export const ANIME_ENTRY_COPY = {
  headline: 'Anime',
  supporting: 'The latest anime releases for subscribers',
} as const;

const CATEGORY_LABELS: Readonly<Record<AnimeCategory, string>> = {
  'english': 'English translated',
  'non-english': 'Other translations',
  'raw': 'Untranslated',
  'music-video': 'Music videos',
};

export function categoryLabel(category: AnimeCategory): string {
  return CATEGORY_LABELS[category];
}

export function filterCategory(filter: AnimeFilter): AnimeCategory | null {
  return filter === 'all' ? null : filter;
}

export function normalizeAnimeQuery(text: string): string {
  return text.trim().slice(0, ANIME_QUERY_MAX_LENGTH);
}

export function searchedFor(query: string): string {
  return `For “${query}”`;
}

function count(value: number, one: string, many: string): string {
  return `${value.toLocaleString('en-US')} ${value === 1 ? one : many}`;
}

export function releaseStats(release: AnimeRelease): string {
  return [count(release.seeds, 'seed', 'seeds'), count(release.peers, 'peer', 'peers'), count(release.downloadCount, 'download', 'downloads')].join(' · ');
}

export function uploadedLabel(uploadedAt: string): string {
  const time = Date.parse(uploadedAt);
  if (!Number.isFinite(time)) return '';
  const when = new Date(time).toLocaleString(undefined, {year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  return `Uploaded ${when}`;
}

export function feedFooter(shown: number): string {
  if (shown >= ANIME_RELEASE_LIMIT) return `Showing the latest ${ANIME_RELEASE_LIMIT} releases. Refine your search for a specific title.`;
  return `${count(shown, 'release', 'releases')} in this feed.`;
}

export type AnimeListState = 'loading' | 'unavailable' | 'ready';

export interface AnimeListView {
  state: AnimeListState;
  releases: readonly AnimeRelease[];
  refreshFailed: boolean;
}

export type AnimeItem =
  | {type: 'banner'; key: 'banner'}
  | {type: 'loading'; key: 'loading'}
  | {type: 'unavailable'; key: 'unavailable'}
  | {type: 'empty'; key: 'empty'}
  | {type: 'release'; key: string; release: AnimeRelease}
  | {type: 'footer'; key: 'footer'; text: string};

export function animeItems(view: AnimeListView): AnimeItem[] {
  if (view.state === 'loading') return [{type: 'loading', key: 'loading'}];
  if (view.state === 'unavailable') return [{type: 'unavailable', key: 'unavailable'}];
  const items: AnimeItem[] = view.refreshFailed ? [{type: 'banner', key: 'banner'}] : [];
  if (view.releases.length === 0) {
    items.push({type: 'empty', key: 'empty'});
    return items;
  }
  for (const release of view.releases) items.push({type: 'release', key: String(release.id), release});
  items.push({type: 'footer', key: 'footer', text: feedFooter(view.releases.length)});
  return items;
}
