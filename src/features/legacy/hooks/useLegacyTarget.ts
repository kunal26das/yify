import {skipToken, useQuery} from '@tanstack/react-query';
import type {FindResponse, LegacyMovieResponse} from '@/core/domain/api';
import {imdbFromShowDigits} from '@/core/domain/legacyUrls';
import {titleHref} from '@/core/navigation/hrefs';
import {findQueryOptions, legacyMovieQueryOptions} from '@/core/query/options';
import type {LegacyTarget} from '../legacyTarget';
import {firstParam, isFinalMiss, parseV1Id} from '../legacyTarget';

interface ResolutionQuery {
  data: FindResponse | LegacyMovieResponse | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

function targetOf(enabled: boolean, query: ResolutionQuery): LegacyTarget {
  if (!enabled) return {state: 'old-link'};
  if (query.data !== undefined) return {state: 'resolved', href: titleHref(query.data.match.key, query.data.match.slug)};
  if (!query.isError || query.isFetching) return {state: 'resolving'};
  if (isFinalMiss(query.error)) return {state: 'old-link'};
  return {state: 'error', retry: () => void query.refetch()};
}

export function useLegacyMovieTarget(rawId: string | string[] | undefined): LegacyTarget {
  const v1Id = parseV1Id(rawId);
  const options = legacyMovieQueryOptions(v1Id ?? 0);
  const query = useQuery({...options, queryFn: v1Id === null ? skipToken : options.queryFn});
  return targetOf(v1Id !== null, query);
}

export function useLegacyShowTarget(rawDigits: string | string[] | undefined): LegacyTarget {
  const imdbId = imdbFromShowDigits(firstParam(rawDigits));
  const options = findQueryOptions(imdbId ?? 'tt0000000');
  const query = useQuery({...options, queryFn: imdbId === null ? skipToken : options.queryFn});
  return targetOf(imdbId !== null, query);
}
