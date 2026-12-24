import {cappedStream, declaredLength} from '@/server/http/body';
import {clock} from '@/server/http/clock';
import {fetchStream} from '@/server/http/fetchJson';
import type {ImageSizeParam} from '@/server/http/params';
import type {FetchBudget} from '@/server/http/upstream';
import {parseRetryAfter, UpstreamError} from '@/server/http/upstream';

export const IMAGE_HOST = 'https://image.tmdb.org/t/p';
export const IMAGE_TIMEOUT_MS = 10_000;
export const IMAGE_MAX_BYTES = 5_000_000;
export const IMAGE_TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png']);

export interface StreamedImage {
  body: ReadableStream<Uint8Array>;
  length: number | null;
  contentType: string;
}

export function classifyImage(response: Response): UpstreamError {
  if (response.status === 404) return new UpstreamError('not_found', 404, null);
  if (response.status === 429) return new UpstreamError('rate_limited', 429, parseRetryAfter(response.headers.get('retry-after'), 10, clock().now()));
  if (response.status >= 500) return new UpstreamError('unavailable', response.status, null);
  return new UpstreamError('invalid', response.status, null);
}

export async function openImage(size: ImageSizeParam, file: string, signal: AbortSignal, budget?: FetchBudget): Promise<StreamedImage> {
  const started = clock().now();
  const result = await fetchStream({
    url: `${IMAGE_HOST}/${size}/${file}`,
    host: 'image',
    timeoutMs: IMAGE_TIMEOUT_MS,
    signal,
    budget,
    classify: classifyImage,
  }, 'image/jpeg, image/png');
  const contentType = result.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const length = declaredLength(result.headers);
  if (result.body === null || !IMAGE_TYPES.has(contentType) || (length !== null && length > IMAGE_MAX_BYTES)) {
    result.body?.cancel().catch(() => undefined);
    throw new UpstreamError('invalid', result.status, null);
  }
  const remaining = Math.max(1, IMAGE_TIMEOUT_MS - (clock().now() - started));
  return {body: cappedStream(result.body, IMAGE_MAX_BYTES, remaining), length, contentType};
}
