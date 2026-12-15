import {skipToken, useQuery} from '@tanstack/react-query';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionCode} from '@/core/domain/providers';
import type {TitleDetails} from '@/core/domain/title';
import {titleQueryOptions} from '@/core/query/options';

const NO_TITLE: TitleKey = 'movie:0';

export function useFeaturedDetails(key: TitleKey | null, region: RegionCode): TitleDetails | null {
  const options = titleQueryOptions(key ?? NO_TITLE, region);
  const query = useQuery({...options, queryFn: key === null ? skipToken : options.queryFn});
  return key === null ? null : query.data ?? null;
}
