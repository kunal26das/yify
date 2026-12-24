import {legacyMovieId, showNumberFromDigits} from '@/core/domain/legacyUrls';
import type {LegacyTarget} from '../legacyTarget';
import {firstParam} from '../legacyTarget';

export function useLegacyMovieTarget(rawId: string | string[] | undefined): LegacyTarget {
  const id = legacyMovieId(firstParam(rawId));
  return id === null ? {state: 'old-link'} : {state: 'resolved', href: `/title/movie/${id}`};
}

export function useLegacyShowTarget(rawDigits: string | string[] | undefined): LegacyTarget {
  const number = showNumberFromDigits(firstParam(rawDigits));
  return number === null ? {state: 'old-link'} : {state: 'resolved', href: `/title/tv/${number}`};
}
