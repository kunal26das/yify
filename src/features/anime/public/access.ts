import {useQuery} from '@tanstack/react-query';
import {useSession} from '@/features/account/public/session';
import {usePlus} from '@/features/monetization/public/plus';
import type {AnimeAccessStatus, EntitlementContext} from '../animeQueries';
import {ANIME_ACCESS_STALE_MS, ANIME_GC_MS, animeAccessStatus, animeKeys, checkAnimeAccess, retryTransient} from '../animeQueries';
import {readIdToken} from '../idToken';

export type {AnimeAccessStatus};

export interface AnimeAccess {
  status: AnimeAccessStatus;
  retry(): void;
}

export function useAnimeAccess(): AnimeAccess {
  const session = useSession();
  const {status, entitlement} = usePlus();
  const uid = session.ready ? session.account?.uid ?? null : null;
  const context: EntitlementContext = {
    plus: status,
    active: entitlement.active,
    productId: entitlement.productId,
    expiresAt: entitlement.expiresAt,
    willRenew: entitlement.willRenew,
    billingIssue: entitlement.billingIssue,
  };
  const query = useQuery({
    queryKey: animeKeys.access(uid ?? '', context),
    queryFn: ({signal}) => checkAnimeAccess(readIdToken, signal),
    enabled: uid !== null,
    staleTime: ANIME_ACCESS_STALE_MS,
    gcTime: ANIME_GC_MS,
    retry: retryTransient,
  });
  return {
    status: animeAccessStatus({ready: session.ready, uid}, {data: query.data, isError: query.isError}),
    retry: () => {
      void query.refetch();
    },
  };
}
