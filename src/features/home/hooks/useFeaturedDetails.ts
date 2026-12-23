import {skipToken, useQuery} from '@tanstack/react-query';
import type {MovieTitle} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {movieQueryOptions} from '@/core/query/options';

export function useFeaturedDetails(key: TitleKey, load: boolean): MovieTitle | null {
  const options = movieQueryOptions(key);
  const query = useQuery({...options, queryFn: load ? options.queryFn : skipToken, retryOnMount: false});
  return query.data ?? null;
}
