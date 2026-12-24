export const SEARCH_COPY = {
  screen: 'Search',
  recent: 'Recent searches',
  clearAll: 'Clear all',
  historyCleared: 'Search history cleared',
  clearFilters: 'Clear filters',
  searchEmptyBody: 'Check the spelling or try fewer words.',
  browseEmpty: 'No movies match these filters',
  loadError: "Couldn't load results",
  loadMoreError: "Couldn't load more results.",
  refreshError: "Couldn't refresh. Showing saved results.",
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
  loadMore: 'Load more',
  loading: 'Loading results',
  genreChip: 'Genre',
  qualityChip: 'Quality',
  ratingChip: 'Rating',
  sortChip: 'Sort',
  orderChip: 'Order',
  genreSheet: 'Genre',
  qualitySheet: 'Quality',
  ratingSheet: 'Minimum rating',
  sortSheet: 'Sort by',
  orderSheet: 'Order',
  anyGenre: 'All',
  anyQuality: 'All',
  anyRating: 'Any',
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
