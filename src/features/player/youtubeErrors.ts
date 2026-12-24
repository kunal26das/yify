import {hasOwn} from '@/core/domain/objects';

export type YouTubeErrorCode =
  | 'invalid_parameter'
  | 'html5_error'
  | 'video_not_found'
  | 'embed_not_allowed'
  | 'missing_client_identity'
  | 'handshake_timeout'
  | 'unknown';

export const YOUTUBE_ERRORS: Readonly<Record<string, Exclude<YouTubeErrorCode, 'unknown'>>> = {
  '2': 'invalid_parameter', invalid_parameter: 'invalid_parameter',
  '5': 'html5_error', HTML5_error: 'html5_error',
  '100': 'video_not_found', video_not_found: 'video_not_found',
  '101': 'embed_not_allowed', '150': 'embed_not_allowed', embed_not_allowed: 'embed_not_allowed',
  '153': 'missing_client_identity', handshake_timeout: 'handshake_timeout',
};

const EXPECTED: ReadonlySet<YouTubeErrorCode> = new Set<YouTubeErrorCode>(['video_not_found', 'embed_not_allowed']);

export function youtubeErrorCode(value: unknown): YouTubeErrorCode {
  if (typeof value !== 'string' && typeof value !== 'number') return 'unknown';
  const key = String(value);
  return hasOwn(YOUTUBE_ERRORS, key) ? YOUTUBE_ERRORS[key] : 'unknown';
}

export function isExpectedYouTubeError(code: YouTubeErrorCode): boolean {
  return EXPECTED.has(code);
}
