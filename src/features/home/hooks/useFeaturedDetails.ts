import {skipToken, useQuery} from '@tanstack/react-query';
import type {MovieTitle} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {movieQueryOptions} from '@/core/query/options';

const NO_TITLE: TitleKey = 'movie:0';

export function useFeaturedDetails(key: TitleKey | null): MovieTitle | null {
  const options = movieQueryOptions(key ?? NO_TITLE);
  const query = useQuery({...options, queryFn: key === null ? skipToken : options.queryFn});
  return key === null ? null : query.data ?? null;
}
