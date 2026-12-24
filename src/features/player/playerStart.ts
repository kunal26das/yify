import type {OperationOutcome} from '@/core/platform/telemetry/operations';
import type {YouTubeErrorCode} from './youtubeErrors';
import {isExpectedYouTubeError} from './youtubeErrors';

export type PlayerStart =
  | {kind: 'playing'}
  | {kind: 'blocked'}
  | {kind: 'api_timeout'}
  | {kind: 'error'; code: YouTubeErrorCode};

export type PlayerStartResult = 'playing' | 'blocked' | 'api_timeout' | `error_${YouTubeErrorCode}`;

export const PLAYER_START_OPERATION = 'player.start';
export const AUTOPLAY_BLOCKED_MS = 4000;

export function playerStartResult(start: PlayerStart): PlayerStartResult {
  return start.kind === 'error' ? `error_${start.code}` : start.kind;
}

export function playerStartOutcome(start: PlayerStart): OperationOutcome {
  if (start.kind === 'playing') return 'ok';
  if (start.kind === 'blocked') return 'blocked';
  if (start.kind === 'api_timeout') return 'timeout';
  if (start.code === 'video_not_found') return 'http_404';
  return isExpectedYouTubeError(start.code) ? 'blocked' : 'unknown';
}
