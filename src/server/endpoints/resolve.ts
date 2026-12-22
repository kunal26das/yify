import type {ResolvedTitle, ResolveRequest, ResolveResponse, V1Candidate} from '@/core/domain/api';
import {DEFAULT_CATALOG_QUERY} from '@/core/domain/catalog';
import {fixturesEnabled} from '@/server/env';
import {fixtureLegacyMovie, fixtureSearch} from '@/server/fixtures/catalog';
import type {CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {queryParams, resolveRequest} from '@/server/http/params';
import {runPool, startCutoff} from '@/server/http/pool';
import {KB, withApi} from '@/server/http/respond';
import type {FetchBudget} from '@/server/http/upstream';
import {hasBudget} from '@/server/http/upstream';
import {legacyMovieLookup} from '@/server/legacy/lookup';
import {loadCatalogSearch} from '@/server/v2catalog/movies';

export const RESOLVE_CUTOFF_MS = 20_000;
export const RESOLVE_CONCURRENCY = 4;
export const RESOLVE_IDS_PER_TOKEN = 10;

type ResolveItem = {kind: 'imdb'; id: string} | {kind: 'v1'; candidate: V1Candidate};

export interface Resolved {
  body: ResolveResponse;
  source: CachedSource;
}

function imdbMatch(imdbId: string, results: readonly {key: ResolvedTitle['key']; slug: string; title: string; year: number | null; posterPath: string | null}[]): ResolvedTitle | null {
  const first = results.length === 1 ? results[0] : undefined;
  return first === undefined ? null : {key: first.key, slug: first.slug, title: first.title, year: first.year, posterPath: first.posterPath, imdbId};
}

export async function resolveIds(request: ResolveRequest, signal: AbortSignal, budget?: FetchBudget): Promise<Resolved> {
  const body: ResolveResponse = {v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: []}};
  const sources: CachedSource[] = [];
  const doneImdb = new Set<string>();
  const doneV1 = new Set<number>();
  const cutoff = startCutoff(RESOLVE_CUTOFF_MS);
  const stop = () => cutoff.signal.aborted || signal.aborted || !hasBudget(budget);
  const items: ResolveItem[] = [
    ...request.imdb.map((id): ResolveItem => ({kind: 'imdb', id})),
    ...request.v1.map((candidate): ResolveItem => ({kind: 'v1', candidate})),
  ];
  const work = runPool(items, {limit: RESOLVE_CONCURRENCY, stop}, async (item) => {
    if (item.kind === 'imdb') {
      const found = await loadCatalogSearch(item.id, DEFAULT_CATALOG_QUERY, {signal, budget});
      if (cutoff.signal.aborted) return;
      sources.push(found.source);
      body.imdb[item.id] = imdbMatch(item.id, found.body.results);
      doneImdb.add(item.id);
      return;
    }
    const found = await legacyMovieLookup(item.candidate.id, signal, budget);
    if (cutoff.signal.aborted) return;
    if (found !== null) sources.push(found.match.source);
    body.v1[String(item.candidate.id)] = found === null ? null : found.match.value;
    doneV1.add(item.candidate.id);
  });
  try {
    await Promise.race([work, cutoff.reached]);
  } finally {
    cutoff.cancel();
  }
  body.failed.imdb = request.imdb.filter((id) => !doneImdb.has(id));
  body.failed.v1 = request.v1.map((candidate) => candidate.id).filter((id) => !doneV1.has(id));
  for (const id of body.failed.imdb) delete body.imdb[id];
  for (const id of body.failed.v1) delete body.v1[String(id)];
  return {body, source: combineSources(sources)};
}

function fixtureResolve(request: ResolveRequest): ResolveResponse {
  const body: ResolveResponse = {v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: []}};
  for (const id of request.imdb) body.imdb[id] = imdbMatch(id, fixtureSearch(id, DEFAULT_CATALOG_QUERY).results);
  for (const candidate of request.v1) body.v1[String(candidate.id)] = fixtureLegacyMovie(candidate.id)?.match ?? null;
  return body;
}

export const resolveRoute = withApi('resolve', {
  deadlineMs: RESOLVE_CUTOFF_MS + 500,
  maxBytes: 120 * KB,
  cost: ({body}) => {
    const parsed = resolveRequest(body);
    return Math.ceil((parsed.imdb.length + parsed.v1.length) / RESOLVE_IDS_PER_TOKEN);
  },
}, async ({url, body: input, signal, budget}) => {
  queryParams(url, []);
  const request = resolveRequest(input);
  if (fixturesEnabled()) return {body: fixtureResolve(request), policy: 'resolve', source: 'fixture'};
  const resolved = await resolveIds(request, signal, budget);
  const failed = resolved.body.failed.imdb.length + resolved.body.failed.v1.length > 0;
  return {body: resolved.body, policy: failed ? 'lastGood' : 'resolve', source: resolved.source};
});
