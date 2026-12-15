import {BodyTooLargeError, declaredLength, discardBody, readBytes, utf8} from './body';
import {clock, sleep, timer} from './clock';
import type {FetchBudget, UpstreamHost} from './upstream';
import {recordUpstream, spend, UpstreamError} from './upstream';

export const UPSTREAM_MAX_BYTES = 3_000_000;
export const NETWORK_RETRY_DELAY_MS = 250;

export interface UpstreamRequest {
  url: string;
  host: UpstreamHost;
  timeoutMs: number;
  signal: AbortSignal;
  budget?: FetchBudget;
  headers?: Record<string, string>;
  maxBytes?: number;
  classify(response: Response): UpstreamError;
}

export type JsonRequest = UpstreamRequest;

export interface BytesResult {
  bytes: Uint8Array<ArrayBuffer>;
  status: number;
  headers: Headers;
}

export interface JsonResult {
  body: unknown;
  bytes: number;
  status: number;
}

function interruption(request: UpstreamRequest, attempt: AbortSignal): UpstreamError | null {
  if (request.signal.aborted) throw request.signal.reason;
  return attempt.aborted ? new UpstreamError('timeout', null, null) : null;
}

async function readCapped(request: UpstreamRequest, response: Response, attempt: AbortSignal): Promise<BytesResult> {
  const maxBytes = request.maxBytes ?? UPSTREAM_MAX_BYTES;
  const declared = declaredLength(response.headers);
  if (declared !== null && declared > maxBytes) {
    discardBody(response);
    throw new UpstreamError('invalid', response.status, null);
  }
  try {
    return {bytes: await readBytes(response.body, maxBytes), status: response.status, headers: response.headers};
  } catch (error) {
    if (error instanceof BodyTooLargeError) throw new UpstreamError('invalid', response.status, null);
    throw interruption(request, attempt) ?? new UpstreamError('unavailable', response.status, null);
  }
}

async function attempt(request: UpstreamRequest, accept: string): Promise<BytesResult | 'network'> {
  spend(request.budget);
  const attemptTimer = timer(request.timeoutMs);
  const started = clock().now();
  let status: number | null = null;
  try {
    let response: Response;
    try {
      response = await fetch(request.url, {
        headers: {'Accept': accept, ...request.headers},
        signal: AbortSignal.any([request.signal, attemptTimer.signal]),
      });
    } catch {
      const stopped = interruption(request, attemptTimer.signal);
      if (stopped !== null) throw stopped;
      return 'network';
    }
    status = response.status;
    if (!response.ok) {
      discardBody(response);
      throw request.classify(response);
    }
    return await readCapped(request, response, attemptTimer.signal);
  } finally {
    attemptTimer.cancel();
    recordUpstream(request.budget, {host: request.host, status, ms: clock().now() - started});
  }
}

export async function fetchBytes(request: UpstreamRequest, accept: string = '*/*'): Promise<BytesResult> {
  request.signal.throwIfAborted();
  const first = await attempt(request, accept);
  if (first !== 'network') return first;
  await sleep(NETWORK_RETRY_DELAY_MS, request.signal);
  const second = await attempt(request, accept);
  if (second !== 'network') return second;
  throw new UpstreamError('unavailable', null, null);
}

export async function fetchJson(request: JsonRequest): Promise<JsonResult> {
  const result = await fetchBytes(request, 'application/json');
  try {
    return {body: JSON.parse(utf8(result.bytes)), bytes: result.bytes.byteLength, status: result.status};
  } catch {
    throw new UpstreamError('invalid', result.status, null);
  }
}
