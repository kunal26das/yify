import type {ImmutableRequest} from 'expo-router/server';
import type {LegacyParams} from '@/core/domain/legacyUrls';
import {legacyMovieId, legacyMoviesToSearch, showNumberFromDigits} from '@/core/domain/legacyUrls';
import {searchPath} from '@/core/domain/search';
import {fixturesEnabled} from '@/server/env';
import {fixtureMovie} from '@/server/fixtures/catalog';
import {createAdmission} from '@/server/http/admission';
import {timer} from '@/server/http/clock';
import {createFetchBudget} from '@/server/http/upstream';
import {movieDetails} from '@/server/v2catalog/movies';
import {movieSummary} from '@/server/v2catalog/project';

export const LOOKUP_BUDGET_MS = 5000;

export const APP_REDIRECTS: Readonly<Record<string, string>> = {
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

const MOVIE = /^\/movie\/([^/]+)$/;
const SHOW = /^\/show\/([^/]+)$/;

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
  const budget = timer(LOOKUP_BUDGET_MS);
  const signal = AbortSignal.any([budget.signal, request.signal]);
  const stopped = new Promise<null>((resolve) => {
    if (signal.aborted) resolve(null);
    signal.addEventListener('abort', () => resolve(null), {once: true});
  });
  const lookup = work(signal).catch(() => null);
  lookup.then(() => permit.release(), () => permit.release());
  try {
    return await Promise.race([lookup, stopped]);
  } finally {
    budget.cancel();
  }
}

async function movieSlug(request: Request, id: number): Promise<string | null> {
  if (fixturesEnabled()) return fixtureMovie(id)?.title.slug ?? null;
  return withinBudget(request, async (signal) => {
    const details = await movieDetails(id, {signal, budget: createFetchBudget()});
    return movieSummary(details.value)?.slug || null;
  });
}

async function movieRedirect(request: Request, id: number): Promise<Response> {
  const slug = await movieSlug(request, id);
  return redirect(slug === null ? `/title/movie/${id}` : `/title/movie/${id}-${slug}`);
}

export async function legacyRedirect(request: Request): Promise<Response | undefined> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/movies') return redirect(searchPath(legacyMoviesToSearch(legacyParams(url))));
    if (path === '/shows') return redirect('/');
    if (Object.hasOwn(APP_REDIRECTS, path)) return redirect(`${APP_REDIRECTS[path]}${url.search}`);
    const movie = MOVIE.exec(path);
    const movieId = movie === null ? null : legacyMovieId(movie[1]);
    if (movieId !== null) return await movieRedirect(request, movieId);
    const show = SHOW.exec(path);
    const showNumber = show === null ? null : showNumberFromDigits(show[1]);
    return showNumber === null ? undefined : redirect(`/title/tv/${showNumber}`);
  } catch {
    return undefined;
  }
}
