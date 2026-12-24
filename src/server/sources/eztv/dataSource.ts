import {APP_NAME, APP_VERSION, SITE_ORIGIN} from '@/core/config/app';
import {ResponseCache} from '@/server/sources/http/responseCache';
import {InvalidResponseError, requestJson} from '@/server/sources/http/jsonRequest';
import type {Diagnostics} from '@/server/sources/types/diagnostics';
import {NOOP_DIAGNOSTICS} from '@/server/sources/types/diagnostics';
import type {EztvTorrentsResponse} from './dto';

export const EZTV_BASE_URL = 'https://eztvx.to/api';

export type EztvHostLabel = 'shows' | 'shows-wf' | 'shows-tf';

export interface EztvFallbackHost {
  hostname: string;
  label: EztvHostLabel;
}

export const EZTV_FALLBACK_HOSTS: readonly EztvFallbackHost[] = [
  {hostname: 'eztv.wf', label: 'shows-wf'},
  {hostname: 'eztv.tf', label: 'shows-tf'},
];

const FALLBACK_BASE_URLS: readonly string[] = EZTV_FALLBACK_HOSTS.map((host) => `https://${host.hostname}/api`);

export const EZTV_REQUEST_HEADERS: Readonly<Record<string, string>> = {
  'Accept': 'application/json',
  'User-Agent': `${APP_NAME}/${APP_VERSION} (+${SITE_ORIGIN})`,
};

export const EZTV_MAX_LIMIT = 50;

const REQUEST_TIMEOUT_MS = 12000;
const RESPONSE_TTL_MS = 60_000;

export interface ListTorrentsApiParams {
  page: number;
  limit?: number;
  imdb_id?: string;
}

export interface EztvApi {
  getTorrents(params: ListTorrentsApiParams): Promise<EztvTorrentsResponse>;
}

export class EztvUnavailableError extends Error {
  constructor(cause?: unknown) {
    super(cause instanceof Error ? cause.message : 'EZTV is unreachable');
    this.name = 'EztvUnavailableError';
  }
}

export class EztvChallengeError extends Error {
  constructor() {
    super('EZTV answered with a challenge instead of the API');
    this.name = 'EztvChallengeError';
  }
}

export function isEztvChallenge(response: Response): boolean {
  if (response.status === 403 && response.headers?.get('cf-mitigated')?.trim().toLowerCase() === 'challenge') return true;
  return response.ok && /^text\/html\b/i.test(response.headers?.get('content-type')?.trim() ?? '');
}

export function eztvHostLabel(url: string): EztvHostLabel {
  const hostname = /^https:\/\/([^/?#:]+)/i.exec(url)?.[1]?.toLowerCase();
  return EZTV_FALLBACK_HOSTS.find((host) => host.hostname === hostname)?.label ?? 'shows';
}

function refusingChallenges(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await fetcher(input, init);
    if (!isEztvChallenge(response)) return response;
    response.body?.cancel().catch(() => undefined);
    throw new EztvChallengeError();
  };
}

export function parseEztvResponse(body: unknown): EztvTorrentsResponse {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) throw new InvalidResponseError('invalid_response', 'envelope');
  const response = body as Record<string, unknown>;
  if (response.torrents == null) {
    const {torrents_count: count, page, limit} = response;
    const exhausted = Number.isSafeInteger(count) && Number(count) > 0
      && Number.isSafeInteger(page) && Number(page) > 1
      && Number.isSafeInteger(limit) && Number(limit) > 0 && Number(limit) <= EZTV_MAX_LIMIT
      && Number(page) > Math.ceil(Number(count) / Number(limit));
    if (count !== 0 && !exhausted) throw new InvalidResponseError('invalid_response', 'torrents_count');
  } else if (!Array.isArray(response.torrents) || response.torrents.some((item) => {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) return true;
    const torrent = item as Record<string, unknown>;
    return !Number.isSafeInteger(torrent.id) || Number(torrent.id) < 1
      || typeof torrent.title !== 'string'
      || (torrent.imdb_id != null && typeof torrent.imdb_id !== 'string');
  })) throw new InvalidResponseError('invalid_response', 'torrents_collection');
  return body as EztvTorrentsResponse;
}

export class EztvApiDataSource implements EztvApi {
  private readonly responses = new ResponseCache();
  private readonly resolveBaseUrl: () => string;
  private readonly diagnostics: Diagnostics;
  private readonly fetcher?: typeof fetch;
  private firstHost = 0;

  constructor(resolveBaseUrl: () => string = () => EZTV_BASE_URL, diagnostics: Diagnostics = NOOP_DIAGNOSTICS,
    fetcher?: typeof fetch) {
    this.resolveBaseUrl = resolveBaseUrl;
    this.diagnostics = diagnostics;
    this.fetcher = fetcher;
  }

  async getTorrents(params: ListTorrentsApiParams): Promise<EztvTorrentsResponse> {
    const searchParams = new URLSearchParams({
      page: String(Math.max(1, params.page)),
      limit: String(Math.min(EZTV_MAX_LIMIT, Math.max(1, params.limit ?? EZTV_MAX_LIMIT))),
    });
    if (params.imdb_id?.trim()) searchParams.set('imdb_id', params.imdb_id.trim());
    const path = `/get-torrents?${searchParams.toString()}`;
    const baseUrls = [this.resolveBaseUrl().replace(/\/+$/, ''), ...FALLBACK_BASE_URLS];
    return this.responses.getOrLoad(`${baseUrls[0]}${path}`, RESPONSE_TTL_MS, () => this.fetchTorrents(baseUrls, path),
      (cache) => this.diagnostics.event('api.eztv.cache', {provider: 'eztv', cache}));
  }

  private async fetchTorrents(baseUrls: readonly string[], path: string): Promise<EztvTorrentsResponse> {
    const fetcher = refusingChallenges(this.fetcher ?? ((input, init) => fetch(input, init)));
    for (let index = Math.min(this.firstHost, baseUrls.length - 1); ; index += 1) {
      try {
        return await requestJson(`${baseUrls[index]}${path}`, {
          diagnostics: this.diagnostics, operation: 'api.eztv.torrents', provider: 'eztv',
          timeoutMs: REQUEST_TIMEOUT_MS, fetcher, init: {headers: EZTV_REQUEST_HEADERS},
          parse: parseEztvResponse,
        });
      } catch (error) {
        if (!(error instanceof EztvChallengeError) || index >= baseUrls.length - 1) throw new EztvUnavailableError(error);
        this.firstHost = Math.max(this.firstHost, index + 1);
      }
    }
  }
}
