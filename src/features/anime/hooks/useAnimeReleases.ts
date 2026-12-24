import {useQuery} from '@tanstack/react-query';
import type {AnimeQuery} from '@/core/api/endpoints';
import {useSession} from '@/features/account/public/session';
import {ANIME_GC_MS, ANIME_RELEASES_STALE_MS, animeKeys, loadAnimeReleases, retryTransient} from '../animeQueries';
import {readIdToken} from '../idToken';

export function useAnimeReleases(request: AnimeQuery, enabled: boolean) {
  const session = useSession();
  const uid = session.account?.uid ?? null;
  return useQuery({
    queryKey: animeKeys.releases(uid ?? '', request),
    queryFn: ({signal}) => loadAnimeReleases(readIdToken, request, signal),
    enabled: enabled && uid !== null,
    staleTime: ANIME_RELEASES_STALE_MS,
    gcTime: ANIME_GC_MS,
    retry: retryTransient,
  });
}
