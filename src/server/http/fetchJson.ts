import {clock, sleep, timer} from './clock';
import type {UpstreamHost} from './log';
import {recordUpstream} from './log';
import type {FetchBudget} from './upstream';
import {spend, UpstreamError} from './upstream';

export const UPSTREAM_MAX_BYTES = 3_000_000;
export const NETWORK_RETRY_DELAY_MS = 250;

export interface JsonRequest {
  url: string;
  host: UpstreamHost;
  timeoutMs: number;
  signal: AbortSignal;
  budget?: FetchBudget;
  headers?: Record<string, string>;
  maxBytes?: number;
  classify(response: Response): UpstreamError;
}

export interface JsonResult {
  body: unknown;
  bytes: number;
  status: number;
}

export function discardBody(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

function interruption(request: JsonRequest, attempt: AbortSignal): UpstreamError | null {
  if (request.signal.aborted) throw request.signal.reason;
  return attempt.aborted ? new UpstreamError('timeout', null, null) : null;
}

async function readBody(request: JsonRequest, response: Response, attempt: AbortSignal): Promise<JsonResult> {
  const maxBytes = request.maxBytes ?? UPSTREAM_MAX_BYTES;
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    discardBody(response);
    throw new UpstreamError('invalid', response.status, null);
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw interruption(request, attempt) ?? new UpstreamError('unavailable', response.status, null);
  }
  if (text.length > maxBytes) throw new UpstreamError('invalid', response.status, null);
  try {
    return {body: JSON.parse(text), bytes: text.length, status: response.status};
  } catch {
    throw new UpstreamError('invalid', response.status, null);
  }
}

async function attempt(request: JsonRequest): Promise<JsonResult | 'network'> {
  spend(request.budget);
  const attemptTimer = timer(request.timeoutMs);
  const started = clock().now();
  let status: number | null = null;
  try {
    let response: Response;
    try {
      response = await fetch(request.url, {
        headers: {'Accept': 'application/json', ...request.headers},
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
    return await readBody(request, response, attemptTimer.signal);
  } finally {
    attemptTimer.cancel();
    recordUpstream(request.budget, {host: request.host, status, ms: clock().now() - started});
  }
}

export async function fetchJson(request: JsonRequest): Promise<JsonResult> {
  request.signal.throwIfAborted();
  const first = await attempt(request);
  if (first !== 'network') return first;
  await sleep(NETWORK_RETRY_DELAY_MS, request.signal);
  const second = await attempt(request);
  if (second !== 'network') return second;
  throw new UpstreamError('unavailable', null, null);
}
