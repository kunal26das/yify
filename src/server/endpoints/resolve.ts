import type {ResolveRequest, ResolveResponse, V1Candidate} from '@/core/domain/api';
import {fixturesEnabled, legacyCatalogMode} from '@/server/env';
import {fixtureFind, fixtureLegacyMovie} from '@/server/fixtures/mappings';
import type {CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {resolveRequest, queryParams} from '@/server/http/params';
import {createGate, runPool, startCutoff} from '@/server/http/pool';
import {KB, withApi} from '@/server/http/respond';
import type {FetchBudget} from '@/server/http/upstream';
import {hasBudget} from '@/server/http/upstream';
import {legacyMovieLookup} from '@/server/legacy/lookup';
import {findMatch} from '@/server/tmdb/find';
import {searchTerm, uniqueTitleMatch} from '@/server/tmdb/match';
import {resolvedTitle} from '@/server/tmdb/project';
import {searchList} from '@/server/tmdb/requests';

export const RESOLVE_CUTOFF_MS = 20_000;
export const RESOLVE_TMDB_CONCURRENCY = 6;
export const RESOLVE_LEGACY_CONCURRENCY = 4;
export const RESOLVE_IDS_PER_TOKEN = 10;

type TmdbItem = {kind: 'imdb'; id: string} | {kind: 'title'; candidate: V1Candidate & {title: string; year: number}};

export interface Resolved {
  body: ResolveResponse;
  source: CachedSource;
}

function titled(candidate: V1Candidate): candidate is V1Candidate & {title: string; year: number} {
  return candidate.title !== null && candidate.title.trim() !== '' && candidate.year !== null;
}

export async function resolveIds(request: ResolveRequest, signal: AbortSignal, budget?: FetchBudget): Promise<Resolved> {
  const body: ResolveResponse = {v: 2, imdb: {}, v1: {}, failed: {imdb: [], v1: []}};
  const sources: CachedSource[] = [];
  const doneImdb = new Set<string>();
  const doneV1 = new Set<number>();
  const legacyOn = legacyCatalogMode() === 'on';
  const cutoff = startCutoff(RESOLVE_CUTOFF_MS);
  const stop = () => cutoff.signal.aborted || signal.aborted || !hasBudget(budget);
  const settleV1 = (id: number, value: ResolveResponse['v1'][string]) => {
    if (cutoff.signal.aborted) return;
    body.v1[String(id)] = value;
    doneV1.add(id);
  };
  const legacyGate = createGate(RESOLVE_LEGACY_CONCURRENCY);
  const legacy = async (candidate: V1Candidate) => {
    if (!legacyOn) {
      settleV1(candidate.id, null);
      return;
    }
    await legacyGate(async () => {
      if (stop()) return;
      const found = await legacyMovieLookup(candidate.id, signal, budget);
      if (found !== null) sources.push(found.match.source);
      settleV1(candidate.id, found === null ? null : found.match.value);
    });
  };
  const unmatched: V1Candidate[] = [];
  const tmdbItems: TmdbItem[] = [
    ...request.imdb.map((id): TmdbItem => ({kind: 'imdb', id})),
    ...request.v1.filter(titled).map((candidate): TmdbItem => ({kind: 'title', candidate})),
  ];
  const tmdbPhase = runPool(tmdbItems, {limit: RESOLVE_TMDB_CONCURRENCY, stop}, async (item) => {
    if (item.kind === 'imdb') {
      const match = await findMatch(item.id, signal, budget);
      if (cutoff.signal.aborted) return;
      if (match !== null) sources.push(match.source);
      body.imdb[item.id] = match === null ? null : match.value;
      doneImdb.add(item.id);
      return;
    }
    const results = await searchList('movie', searchTerm(item.candidate.title), 1)(signal, budget);
    sources.push(results.source);
    const match = uniqueTitleMatch(results.value.results, item.candidate.title, item.candidate.year);
    if (match === null) unmatched.push(item.candidate);
    else settleV1(item.candidate.id, resolvedTitle(match, null));
  });
  const untitled = request.v1.filter((candidate) => !titled(candidate));
  const work = Promise.all([
    tmdbPhase.then(() => runPool(unmatched, {limit: RESOLVE_LEGACY_CONCURRENCY, stop}, legacy)),
    runPool(untitled, {limit: RESOLVE_LEGACY_CONCURRENCY, stop}, legacy),
  ]);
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
  for (const id of request.imdb) body.imdb[id] = fixtureFind(id)?.match ?? null;
  for (const candidate of request.v1) {
    body.v1[String(candidate.id)] = legacyCatalogMode() === 'on' ? fixtureLegacyMovie(candidate.id)?.match ?? null : null;
  }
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
