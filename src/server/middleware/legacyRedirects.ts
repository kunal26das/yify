import type {ImmutableRequest} from 'expo-router/server';
import {imdbFromShowDigits, legacyMoviesToSearch, legacyShowsToSearch} from '@/core/domain/legacyUrls';
import type {LegacyParams} from '@/core/domain/legacyUrls';
import {searchPath} from '@/core/domain/search';
import {createAdmission} from '@/server/http/admission';
import {timer} from '@/server/http/clock';
import {createFetchBudget} from '@/server/http/upstream';
import {legacyMovieResponse} from '@/server/legacy/movieResponse';
import {findLookup} from '@/server/lookups';
import {titlePath} from '@/server/tmdb/project';

export const LOOKUP_BUDGET_MS = 5000;

export const APP_REDIRECTS: Readonly<Record<string, string>> = {
  '/guide': '/',
  '/anime': '/',
  '/watchlist': '/library',
  '/history': '/library/recent',
  '/journal': '/library/watched',
  '/preferences': '/settings',
  '/upgrade': '/plus',
  '/browse': '/search',
};

const EXACT_PATHS: readonly string[] = ['/movies', '/shows', ...Object.keys(APP_REDIRECTS)];

export const LEGACY_REDIRECT_PATTERNS: readonly string[] = [...EXACT_PATHS.flatMap((path) => [path, `${path}/`]), '/movie/[id]', '/show/[imdbId]'];

const V1_ID = /^\/movie\/([1-9]\d{0,9})$/;
const SHOW = /^\/show\/([^/]+)$/;
const MAX_V1_ID = 2_147_483_647;

type Request = ImmutableRequest | globalThis.Request;

function redirect(location: string): Response {
  return new Response(null, {status: 301, headers: {'Location': location}});
}

function legacyParams(url: URL): LegacyParams {
  const params: Record<string, string[]> = {};
  for (const [key, value] of url.searchParams) (params[key] ??= []).push(value);
  return params;
}

async function withinBudget<T>(request: Request, work: (signal: AbortSignal) => Promise<T | null>): Promise<T | null> {
  const permit = createAdmission().acquire(request, 'json', 1);
  if (!permit.allowed) return null;
  const caller = request.signal;
  const budget = timer(LOOKUP_BUDGET_MS);
  const signal = AbortSignal.any([budget.signal, caller]);
  const stopped = new Promise<null>((resolve) => {
    if (signal.aborted) resolve(null);
    signal.addEventListener('abort', () => resolve(null), {once: true});
  });
  const lookup = work(signal);
  lookup.then(() => permit.release(), () => permit.release());
  try {
    return await Promise.race([lookup, stopped]);
  } finally {
    budget.cancel();
  }
}

async function lookupRedirect(request: Request, path: string): Promise<Response | undefined> {
  const v1 = V1_ID.exec(path);
  if (v1 !== null) {
    const v1Id = Number(v1[1]);
    if (v1Id > MAX_V1_ID) return undefined;
    const found = await withinBudget(request, (signal) => legacyMovieResponse(v1Id, signal, createFetchBudget()));
    return found === null ? undefined : redirect(found.body.path);
  }
  const show = SHOW.exec(path);
  const imdbId = show === null ? null : imdbFromShowDigits(show[1]);
  if (imdbId === null) return undefined;
  const found = await withinBudget(request, (signal) => findLookup(imdbId, signal, createFetchBudget()));
  return found === null ? undefined : redirect(titlePath(found.body.match.key, found.body.match.slug));
}

export async function legacyRedirect(request: Request): Promise<Response | undefined> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/movies') return redirect(searchPath(legacyMoviesToSearch(legacyParams(url))));
    if (path === '/shows') return redirect(searchPath(legacyShowsToSearch()));
    if (Object.hasOwn(APP_REDIRECTS, path)) return redirect(`${APP_REDIRECTS[path]}${url.search}`);
    return await lookupRedirect(request, path);
  } catch {
    return undefined;
  }
}
