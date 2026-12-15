import type {TitleSnapshot} from '@/core/domain/library';
import type {TitleSummary} from '@/core/domain/title';
import {contentId, track} from '@/core/platform/telemetry/events';
import {showSnackbar, UNDO_LABEL} from '@/core/ui/components/SnackbarHost';
import {removeFromWatchlist, restoreWatchlistEntry, toggleWatchlist} from '@/features/library/public/watchlist';
import {HOME_COPY} from './copy';

export function titleSnapshot(title: TitleSummary): TitleSnapshot {
  return {title: title.title, year: title.year, posterPath: title.posterPath, slug: title.slug};
}

function trackRemoval(title: TitleSummary): void {
  track({name: 'watchlist_remove', params: {content_type: title.type, content_id: contentId(title.type, title.id)}});
}

export function toggleFeaturedWatchlist(title: TitleSummary, inWatchlist: boolean): void {
  if (inWatchlist) {
    const removed = removeFromWatchlist(title.key);
    if (removed === null) return;
    trackRemoval(title);
    showSnackbar({
      message: HOME_COPY.removedFromWatchlist,
      action: {label: UNDO_LABEL, onPress: () => restoreWatchlistEntry(removed)},
      duration: 'long',
    });
    return;
  }
  const result = toggleWatchlist(title.key, titleSnapshot(title));
  if (result === 'full') {
    showSnackbar({message: HOME_COPY.watchlistFull, duration: 'long'});
    return;
  }
  if (result === 'removed') {
    trackRemoval(title);
    showSnackbar({message: HOME_COPY.removedFromWatchlist, duration: 'short'});
    return;
  }
  track({name: 'watchlist_add', params: {content_type: title.type, content_id: contentId(title.type, title.id), surface: 'home'}});
  showSnackbar({message: HOME_COPY.addedToWatchlist, duration: 'short'});
}
