import {APP_VERSION, SITE_ORIGIN} from '@/core/config/app';
import {SENTRY_DSN, SENTRY_ENVELOPE_URL} from '@/core/config/telemetry';
import {clock, timer} from './clock';
import {getServerState} from './state';

export type ServerEventKind = 'internal' | 'tmdb_auth';

export interface ServerEventContext {
  route: string;
  colo: string | null;
  forwardedHost: string | null;
}

export const REPORT_TIMEOUT_MS = 1000;
export const REPORT_THROTTLE_MS = 60_000;
export const PRODUCTION_HOST = new URL(SITE_ORIGIN).host;

export function sentryEnvironment(forwardedHost: string): 'production' | 'preview' {
  return forwardedHost.trim().toLowerCase() === PRODUCTION_HOST ? 'production' : 'preview';
}

export function serverEventEnvelope(kind: ServerEventKind, context: ServerEventContext & {forwardedHost: string},
  eventId: string, now: number): string {
  const timestamp = new Date(now).toISOString();
  const event = JSON.stringify({
    event_id: eventId,
    timestamp,
    platform: 'javascript',
    level: 'error',
    logger: 'yify-server',
    environment: sentryEnvironment(context.forwardedHost),
    release: `yify@${APP_VERSION}`,
    message: {formatted: kind},
    tags: {route: context.route, colo: context.colo ?? 'unknown'},
  });
  const header = JSON.stringify({event_id: eventId, sent_at: timestamp, dsn: SENTRY_DSN});
  const item = JSON.stringify({type: 'event', length: new TextEncoder().encode(event).length});
  return `${header}\n${item}\n${event}`;
}

function throttled(kind: ServerEventKind, now: number): boolean {
  const {reported} = getServerState();
  const last = reported.get(kind);
  if (last !== undefined && now - last < REPORT_THROTTLE_MS && now >= last) return true;
  reported.set(kind, now);
  return false;
}

export async function reportServerEvent(kind: ServerEventKind, context: ServerEventContext): Promise<boolean> {
  const forwardedHost = context.forwardedHost?.trim();
  if (!forwardedHost) return false;
  const now = clock().now();
  if (throttled(kind, now)) return false;
  const eventId = crypto.randomUUID().replaceAll('-', '');
  const body = serverEventEnvelope(kind, {...context, forwardedHost}, eventId, now);
  const deadline = timer(REPORT_TIMEOUT_MS);
  try {
    const response = await fetch(SENTRY_ENVELOPE_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-sentry-envelope'},
      body,
      signal: deadline.signal,
    });
    response.body?.cancel().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  } finally {
    deadline.cancel();
  }
}
