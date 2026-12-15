import {firebaseAuthHost} from '@/server/env';
import {BodyTooLargeError, readBytes} from '@/server/http/body';
import {clock, timer} from '@/server/http/clock';
import {logLine} from '@/server/http/log';

export type FirebaseProxyArea = 'auth' | 'firebase';

export const PROXY_PATH = /^[A-Za-z0-9._/-]{1,200}$/;
export const PROXY_MAX_BODY_BYTES = 64 * 1024;
export const PROXY_TIMEOUT_MS = 15_000;
export const PROXY_FRAME_POLICY = "frame-ancestors 'self'";

const STRIPPED_REQUEST = /^(?:host|cf-.*|x-forwarded-.*|x-real-ip|connection|keep-alive|transfer-encoding|content-length|upgrade|te|expect|proxy-.*)$/i;
const STRIPPED_RESPONSE = /^(?:connection|keep-alive|transfer-encoding|content-encoding|content-length|upgrade|proxy-.*)$/i;
const METHODS: Readonly<Record<FirebaseProxyArea, readonly string[]>> = {auth: ['GET', 'HEAD', 'POST'], firebase: ['GET', 'HEAD']};

function proxyHeaders(source?: Headers): Headers {
  const headers = new Headers();
  if (source !== undefined) {
    const cookies = typeof source.getSetCookie === 'function' ? source.getSetCookie() : null;
    for (const [name, value] of source) {
      if (STRIPPED_RESPONSE.test(name) || (cookies !== null && name.toLowerCase() === 'set-cookie')) continue;
      headers.append(name, value);
    }
    for (const cookie of cookies ?? []) headers.append('Set-Cookie', cookie);
  }
  headers.set('Cache-Control', 'no-store');
  headers.set('Content-Security-Policy', PROXY_FRAME_POLICY);
  headers.set('Content-Security-Policy-Report-Only', PROXY_FRAME_POLICY);
  return headers;
}

function failure(status: number, message: string, extra: Record<string, string> = {}): Response {
  const headers = proxyHeaders();
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  headers.set('X-Content-Type-Options', 'nosniff');
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return new Response(message, {status, headers});
}

export function validProxyPath(path: string | undefined): path is string {
  return path !== undefined && PROXY_PATH.test(path) && path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export function forwardedHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const [name, value] of source) {
    if (!STRIPPED_REQUEST.test(name)) headers.append(name, value);
  }
  return headers;
}

async function requestBody(request: Request, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (request.method !== 'POST') return undefined;
  const declared = request.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > PROXY_MAX_BODY_BYTES) throw new BodyTooLargeError();
  return readBytes(request.body, PROXY_MAX_BODY_BYTES, signal);
}

export async function proxyFirebase(request: Request, area: FirebaseProxyArea, path: string): Promise<Response> {
  const started = clock().now();
  let upstreamStatus: number | null = null;
  const finish = (response: Response): Response => {
    logLine({t: 'api', route: `${area}-proxy`, status: response.status, ms: clock().now() - started, source: 'upstream', colo: request.headers.get('eas-colo'),
      upstream: upstreamStatus === null ? [] : [{host: 'firebase', status: upstreamStatus, ms: clock().now() - started}]});
    return response;
  };
  if (!METHODS[area].includes(request.method)) return finish(failure(405, 'Method not allowed', {'Allow': METHODS[area].join(', ')}));
  if (!validProxyPath(path)) return finish(failure(404, 'Not found'));
  const deadline = timer(PROXY_TIMEOUT_MS);
  let body: Uint8Array<ArrayBuffer> | undefined;
  try {
    body = await requestBody(request, deadline.signal);
  } catch (error) {
    deadline.cancel();
    if (deadline.signal.aborted) return finish(failure(408, 'Request timeout'));
    return finish(error instanceof BodyTooLargeError ? failure(413, 'Payload too large') : failure(400, 'Bad request'));
  }
  const target = new URL(`https://${firebaseAuthHost()}/__/${area}/${path}`);
  target.search = new URL(request.url).search;
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request.headers),
      body,
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, deadline.signal]),
    });
    upstreamStatus = upstream.status;
    const empty = request.method === 'HEAD' || [101, 204, 205, 304].includes(upstream.status);
    return finish(new Response(empty ? null : upstream.body, {status: upstream.status, statusText: upstream.statusText, headers: proxyHeaders(upstream.headers)}));
  } catch {
    return finish(deadline.signal.aborted ? failure(504, 'Gateway timeout') : failure(502, 'Bad gateway'));
  } finally {
    deadline.cancel();
  }
}
