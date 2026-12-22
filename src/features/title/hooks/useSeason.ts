import {useQuery} from '@tanstack/react-query';
import type {EpisodeRelease} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {seasonQueryOptions} from '@/core/query/options';
import type {LoadStatus} from './useTitle';
import {loadStatus} from './useTitle';

export interface SeasonView {
  episodes: readonly EpisodeRelease[] | null;
  status: LoadStatus;
  retry(): void;
}

export function useSeason(key: TitleKey, seasonNumber: number): SeasonView {
  const query = useQuery(seasonQueryOptions(key, seasonNumber));
  return {
    episodes: query.data?.episodes ?? null,
    status: loadStatus(query),
    retry: () => {
      void query.refetch();
    },
  };
}
