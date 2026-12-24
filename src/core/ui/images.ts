import {isSafeImageUrl, isTmdbRasterPath, isTmdbVectorPath} from '@/core/domain/artwork';
import type {ImageHostMode} from './imageHost';
import {getImageHostMode} from './imageHost';
import {IMAGE_PROXY_ORIGIN} from './media/imageOrigin';

export type ImageSize = 'w92' | 'w154' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'w1280' | 'h632';

export const TMDB_IMAGE_ORIGIN = 'https://image.tmdb.org';

export function imageUrl(path: string | null, size: ImageSize, mode: ImageHostMode = getImageHostMode()): string | null {
  if (path === null) return null;
  if (isTmdbVectorPath(path)) return `${TMDB_IMAGE_ORIGIN}/t/p/original${path}`;
  if (isTmdbRasterPath(path)) {
    if (mode === 'proxy') return `${IMAGE_PROXY_ORIGIN}/api/v2/img/${size}${path}`;
    return `${TMDB_IMAGE_ORIGIN}/t/p/${size}${path}`;
  }
  return isSafeImageUrl(path) ? path : null;
}
