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

export interface StreamResult {
  body: ReadableStream<Uint8Array> | null;
  status: number;
  headers: Headers;
}

export interface JsonResult {
  body: unknown;
  bytes: number;
  status: number;
}

type Consume<T> = (response: Response, attempt: AbortSignal) => Promise<T>;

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
    return {bytes: await readBytes(response.body, maxBytes, AbortSignal.any([request.signal, attempt])), status: response.status, headers: response.headers};
  } catch (error) {
    if (error instanceof BodyTooLargeError) throw new UpstreamError('invalid', response.status, null);
    throw interruption(request, attempt) ?? new UpstreamError('unavailable', response.status, null);
  }
}

async function attempt<T>(request: UpstreamRequest, accept: string, consume: Consume<T>): Promise<T | 'network'> {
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
    return await consume(response, attemptTimer.signal);
  } finally {
    attemptTimer.cancel();
    recordUpstream(request.budget, {host: request.host, status, ms: clock().now() - started});
  }
}

async function withRetry<T>(request: UpstreamRequest, accept: string, consume: Consume<T>): Promise<T> {
  request.signal.throwIfAborted();
  const first = await attempt(request, accept, consume);
  if (first !== 'network') return first;
  await sleep(NETWORK_RETRY_DELAY_MS, request.signal);
  const second = await attempt(request, accept, consume);
  if (second !== 'network') return second;
  throw new UpstreamError('unavailable', null, null);
}

export function fetchBytes(request: UpstreamRequest, accept: string = '*/*'): Promise<BytesResult> {
  return withRetry(request, accept, (response, signal) => readCapped(request, response, signal));
}

export function fetchStream(request: UpstreamRequest, accept: string = '*/*'): Promise<StreamResult> {
  return withRetry(request, accept, async (response) => ({body: response.body, status: response.status, headers: response.headers}));
}

export async function fetchJson(request: JsonRequest): Promise<JsonResult> {
  const result = await fetchBytes(request, 'application/json');
  try {
    return {body: JSON.parse(utf8(result.bytes)), bytes: result.bytes.byteLength, status: result.status};
  } catch {
    throw new UpstreamError('invalid', result.status, null);
  }
}
