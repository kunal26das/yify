import {useCallback} from 'react';
import {parseTitleKey} from '@/core/domain/keys';
import {LIMITS} from '@/core/domain/library';
import {shareUrl, titleHref} from '@/core/navigation/hrefs';
import {APP_NAME} from '@/core/config/app';
import {shareLink} from '@/core/platform/share';
import {contentId, track} from '@/core/platform/telemetry/events';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import type {PlusStatus} from '@/features/monetization/public/types';
import {canCreateCustomList, usePlus} from '@/features/monetization/public/plus';
import {LIMIT_COPY} from './copy';
import {useCustomListCount} from './public/lists';
import type {LibraryTarget} from './target';

export const LINK_COPIED = 'Link copied';

export function canShare(target: LibraryTarget): boolean {
  return parseTitleKey(target.key) !== null;
}

export async function shareTarget(target: LibraryTarget): Promise<void> {
  const parsed = parseTitleKey(target.key);
  if (parsed === null) return;
  const {title, year, slug} = target.snapshot;
  const outcome = await shareLink({
    title,
    message: year === null ? `${title} on ${APP_NAME}` : `${title} (${year}) on ${APP_NAME}`,
    url: shareUrl(titleHref(parsed.key, slug)),
  });
  if (outcome === 'copied') showSnackbar({message: LINK_COPIED});
  if (outcome === 'shared' || outcome === 'copied') {
    track({name: 'share', params: {method: outcome === 'shared' ? 'system_sheet' : 'copy_link', content_type: parsed.type, item_id: contentId(parsed.type, parsed.id)}});
  }
}

export function trackWatchlistRemove(target: LibraryTarget): void {
  const parsed = parseTitleKey(target.key);
  if (parsed !== null) track({name: 'watchlist_remove', params: {content_type: parsed.type, content_id: contentId(parsed.type, parsed.id)}});
}

export function useNewListGate(): (proceed: () => void) => void {
  const count = useCustomListCount();
  const plus = usePlus();
  return useCallback((proceed: () => void) => {
    const decide = (status: PlusStatus) => {
      if (count >= LIMITS.listsMax) {
        showSnackbar({message: LIMIT_COPY.listsMax});
        return;
      }
      if (canCreateCustomList({customListCount: count, status}).allowed) proceed();
      else plus.openPaywall('list_limit');
    };
    if (plus.status !== 'unknown') {
      decide(plus.status);
      return;
    }
    plus.ensureKnown().then(decide, () => decide('free'));
  }, [count, plus]);
}
