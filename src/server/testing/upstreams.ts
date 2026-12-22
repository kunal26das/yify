import {clock, utcDate} from '@/server/http/clock';
import {createTmdbHandler} from '../../../scripts/dev/tmdb-fixture-server.mjs';
import type {FetchStub} from './fetchStub';
import {resetServerState, stubFetch} from './fetchStub';
import {createLoaderFetch} from './loaderRecordings';

export const ORIGIN = 'https://yify.expo.app';
export const CATALOG_HOSTS: readonly string[] = ['movies-api.accel.li', 'eztvx.to'];

export type Override = (request: Request, url: URL) => Response | Promise<Response> | null | undefined | Promise<Response | null | undefined>;

export const tmdbFixtures = createTmdbHandler({today: () => utcDate(clock().now())});

export interface Upstreams extends FetchStub {
  hosts(): string[];
  paths(host?: string): string[];
}

export function stubUpstreams(override?: Override): Upstreams {
  resetServerState();
  delete process.env.YIFY_API_FIXTURES;
  delete process.env.TMDB_API_BASE_URL;
  delete process.env.YIFY_LEGACY_API_BASE_URL;
  const catalog = createLoaderFetch();
  const stub = stubFetch(async (request) => {
    const url = new URL(request.url);
    const custom = await override?.(request, url);
    if (custom) return custom;
    if (url.hostname === 'api.themoviedb.org') return tmdbFixtures(request);
    if (CATALOG_HOSTS.includes(url.hostname)) return catalog.fetch(request.url, {signal: request.signal});
    throw new TypeError(`no fixture for ${url.hostname}`);
  });
  return {
    ...stub,
    hosts: () => stub.urls.map((value) => new URL(value).hostname),
    paths: (host?: string) => stub.urls.map((value) => new URL(value)).filter((url) => host === undefined || url.hostname === host)
      .map((url) => `${url.pathname.replace(/^\/3\//, '/')}${url.search.replace(/[?&]api_key=[^&]*/, '').replace(/^&/, '?')}`),
  };
}

export function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {headers});
}

export function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)});
}

export async function readJson(response: Response): Promise<Record<string, unknown>> {
  return await response.json() as Record<string, unknown>;
}
