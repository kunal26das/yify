export const SEARCH_COPY = {
  screen: 'Search',
  recent: 'Recent searches',
  clearAll: 'Clear all',
  historyCleared: 'Search history cleared',
  trending: 'Trending this week',
  trendingError: "Couldn't load Trending this week.",
  peopleCleared: 'Filters cleared for people search',
  clearFilters: 'Clear filters',
  searchEmptyBody: 'Check the spelling or try fewer words.',
  browseEmpty: 'No titles match these filters',
  loadError: "Couldn't load results",
  loadMoreError: "Couldn't load more results.",
  refreshError: "Couldn't refresh. Showing saved results.",
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
  loadMore: 'Load more',
  loading: 'Loading results',
  typeChip: 'Type',
  genreChip: 'Genre',
  yearChip: 'Year',
  ratingChip: 'Rating',
  servicesChip: 'On my services',
  sortChip: 'Sort',
  typeSheet: 'Type',
  genreSheet: 'Genre',
  yearSheet: 'Year',
  ratingSheet: 'Rating',
  sortSheet: 'Sort by',
  anyGenre: 'Any genre',
  anyYear: 'Any year',
  anyRating: 'Any rating',
  customRange: 'Custom range…',
  from: 'From',
  to: 'To',
  apply: 'Apply',
} as const;

const GROUPED = /\B(?=(\d{3})+(?!\d))/g;

export function formatCount(count: number): string {
  return String(Math.max(0, Math.trunc(count))).replace(GROUPED, ',');
}

export function resultCountText(count: number): string {
  return count === 1 ? '1 result' : `${formatCount(count)} results`;
}

export function searchEmptyTitle(q: string): string {
  return `No results for “${q.trim()}”`;
}

export function peopleEmptyTitle(q: string): string {
  return `No people found for “${q.trim()}”`;
}

export function removeRecentLabel(term: string): string {
  return `Remove ${term} from recent searches`;
}

export function sortAccessibleName(option: string): string {
  return `Sort results, currently ${option}`;
}
