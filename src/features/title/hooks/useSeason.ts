import {useQuery} from '@tanstack/react-query';
import type {TitleKey} from '@/core/domain/keys';
import type {SeasonDetails} from '@/core/domain/title';
import {seasonQueryOptions} from '@/core/query/options';
import type {LoadStatus} from './useTitle';
import {loadStatus} from './useTitle';

export interface SeasonView {
  season: SeasonDetails | null;
  status: LoadStatus;
  retry(): void;
}

export function useSeason(key: TitleKey, seasonNumber: number): SeasonView {
  const query = useQuery(seasonQueryOptions(key, seasonNumber));
  return {
    season: query.data ?? null,
    status: loadStatus(query),
    retry: () => {
      void query.refetch();
    },
  };
}
