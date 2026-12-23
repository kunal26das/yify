import {searchHref, titleHref} from '@/core/navigation/hrefs';
import {isAlertMovieId} from './newMovies';

export type AlertKind = 'daily-pick' | 'new-release' | 'availability';

export type AlertTarget = {movieId: number; kind: AlertKind} | {count: number; kind: AlertKind};

export function movieNotificationTarget(data: unknown): AlertTarget | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const value = data as Record<string, unknown>;
  const kind: AlertKind = value.kind === 'daily-pick' ? 'daily-pick' : value.kind === 'availability' ? 'availability' : 'new-release';
  if (isAlertMovieId(value.movieId)) return {movieId: value.movieId, kind};
  if ((kind === 'new-release' || kind === 'availability') && typeof value.count === 'number' && Number.isSafeInteger(value.count) && value.count > 0) {
    return {count: value.count, kind};
  }
  return null;
}

export const LIBRARY_HREF = '/library';

export function alertTargetHref(target: AlertTarget): string {
  if ('movieId' in target) return titleHref(`movie:${target.movieId}`, '');
  return target.kind === 'availability' ? LIBRARY_HREF : searchHref({});
}

export function alertHref(data: unknown): string | null {
  const target = movieNotificationTarget(data);
  return target === null ? null : alertTargetHref(target);
}
