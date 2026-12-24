import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {decodeMovieTitleResponse} from '@/core/api/decode';
import {MAX_FACTS_IDS} from '@/core/domain/api';
import type {DiaryInsights, InsightsWindow, TitleFacts} from '@/core/domain/insights';
import {diaryInsights, titleFacts} from '@/core/domain/insights';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import {titleKeyId} from '@/core/domain/keys';
import type {DiaryEntry, HalfStars} from '@/core/domain/library';
import type {LogCapture} from '@/server/testing/capture';
import {captureLogs} from '@/server/testing/capture';
import {resetServerState} from '@/server/testing/fetchStub';

const load = createRequire(import.meta.url);
const {React, createKit} = load('../../src/core/ui/testing/kit.mts');
const {act, render} = load('../helpers/render.mts');
const {QueryClient, QueryClientProvider} = load('@tanstack/react-query');

type Handler = (request: Request, params: Record<string, string>) => Promise<Response>;

interface InsightsHook {
  useDiaryInsights(period: 'year', options: {year: number; facts: boolean}): {insights: DiaryInsights | null; factsLoading: boolean};
  insightFactKeys(entries: readonly DiaryEntry[], window: InsightsWindow): TitleKey[];
}

interface Client {
  setQueryData(key: readonly unknown[], data: unknown): void;
  clear(): void;
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'https://yify.expo.app';
const WINDOW: InsightsWindow = {year: 2026};
const FIXTURE_MOVIES = [23, 24, 28, 29, 26977, 38130, 38698, 38746, 38982, 39166, 40617, 59406, 80687, 80688, 80689, 80691];
const UNKNOWN_MOVIES = Array.from({length: 48}, (_, index) => 100_001 + index);
const SHOWS = Array.from({length: 8}, (_, index) => 9_100_001 + index);
const originalFetch = globalThis.fetch;

let logs: LogCapture;

beforeEach(() => {
  resetServerState();
  process.env.YIFY_API_FIXTURES = '1';
  logs = captureLogs();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  logs.restore();
  delete process.env.YIFY_API_FIXTURES;
  resetServerState();
});

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function diaryEntry(index: number, key: EntryKey, watchedOn: string, rating: HalfStars | null): DiaryEntry {
  return {
    id: `entry-${index}`,
    key,
    snapshot: {title: `Title ${index}`, year: 2026, posterPath: null, slug: `title-${index}`},
    watchedOn,
    rating,
    note: '',
    rewatch: false,
    createdAt: 1_000 + index,
    updatedAt: 1_000 + index,
    deletedAt: 0,
  };
}

function yearOfWatches(): DiaryEntry[] {
  const entries = [
    ...FIXTURE_MOVIES.map((id, index) => diaryEntry(index, `movie:${id}`, `2026-12-${pad(16 - index)}`, ((index % 10) + 1) as HalfStars)),
    ...UNKNOWN_MOVIES.map((id, index) => diaryEntry(100 + index, `movie:${id}`, `2026-${pad(11 - Math.floor(index / 5))}-${pad(28 - (index % 5))}`, null)),
    ...SHOWS.map((id, index) => diaryEntry(200 + index, `tv:${id}`, `2026-${pad(10 - index)}-15`, 7)),
  ];
  return entries.sort((a, b) => (b.watchedOn ?? '').localeCompare(a.watchedOn ?? '') || b.createdAt - a.createdAt);
}

async function adapter(path: string): Promise<Handler> {
  return (await import(pathToFileURL(join(ROOT, 'app/api/v2', path)).href) as {GET: Handler}).GET;
}

async function serveApi(): Promise<string[]> {
  const facts = await adapter('facts+api.ts');
  const title = await adapter('title/[type]/[id]+api.ts');
  const requests: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    requests.push(`${url.pathname}${url.search}`);
    if (url.origin === ORIGIN && url.pathname === '/api/v2/facts') return facts(request, {});
    const movie = /^\/api\/v2\/title\/movie\/(\d+)$/.exec(url.pathname);
    if (url.origin === ORIGIN && movie !== null) return title(request, {type: 'movie', id: movie[1]});
    throw new TypeError(`no API stub for ${url.href}`);
  }) as typeof fetch;
  return requests;
}

async function perTitleFacts(keys: readonly TitleKey[]): Promise<Map<EntryKey, TitleFacts>> {
  const title = await adapter('title/[type]/[id]+api.ts');
  const table = new Map<EntryKey, TitleFacts>();
  for (const key of keys) {
    const id = String(titleKeyId(key));
    const response = await title(new Request(`${ORIGIN}/api/v2/title/movie/${id}`), {type: 'movie', id});
    if (response.status === 404) continue;
    assert.equal(response.status, 200, key);
    table.set(key, titleFacts(decodeMovieTitleResponse(await response.json()).title));
  }
  return table;
}

function factsIds(path: string): number[] {
  return (new URL(path, ORIGIN).searchParams.get('ids') ?? '').split(',').map(Number);
}

async function visit(entries: readonly DiaryEntry[], seed?: (client: Client) => void): Promise<{insights: DiaryInsights; hook: InsightsHook}> {
  const kit = createKit();
  const hook = kit.load('src/features/library/hooks/useDiaryInsights.ts', {
    '../public/diary': {useDiary: (select: (all: readonly DiaryEntry[]) => unknown) => select(entries)},
  }) as InsightsHook;
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}}) as Client;
  seed?.(client);
  let latest: {insights: DiaryInsights | null; factsLoading: boolean} | null = null;
  function Probe() {
    latest = hook.useDiaryInsights('year', {year: WINDOW.year, facts: true});
    return null;
  }
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(Probe)));
  try {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      const current = latest as {insights: DiaryInsights | null; factsLoading: boolean} | null;
      if (current !== null && !current.factsLoading && current.insights !== null) return {insights: current.insights, hook};
    }
    throw new Error('the insights never finished loading');
  } finally {
    view.unmount();
    client.clear();
  }
}

test('a year in review with 64 movies asks for their facts in three requests and shows what the per-title lookups showed', async () => {
  const entries = yearOfWatches();
  const requests = await serveApi();
  const {insights, hook} = await visit(entries);
  const keys = hook.insightFactKeys(entries, WINDOW);
  assert.equal(keys.length, 60);
  assert.deepEqual(requests.map((path) => new URL(path, ORIGIN).pathname), ['/api/v2/facts', '/api/v2/facts', '/api/v2/facts']);
  assert.deepEqual(requests.map((path) => factsIds(path).length), [MAX_FACTS_IDS, MAX_FACTS_IDS, keys.length - 2 * MAX_FACTS_IDS]);
  for (const path of requests) assert.deepEqual(factsIds(path), [...factsIds(path)].sort((a, b) => a - b));
  assert.deepEqual(requests.flatMap(factsIds).sort((a, b) => a - b), keys.map(titleKeyId).sort((a, b) => a - b));
  const perTitle = await perTitleFacts(keys);
  assert.equal(perTitle.size, FIXTURE_MOVIES.length);
  assert.deepEqual(insights, diaryInsights(entries, WINDOW, (key) => perTitle.get(key) ?? null));
  assert.equal(insights.watches, 72);
  assert.equal(insights.movies, 64);
  assert.equal(insights.tvShows, 8);
  assert.equal(insights.knownRuntimeMinutes, 1834);
  assert.deepEqual(insights.topGenres, [
    {name: 'Action', count: 12}, {name: 'Sci-Fi', count: 6}, {name: 'Drama', count: 5}, {name: 'Adventure', count: 4}, {name: 'Comedy', count: 4},
  ]);
});

test('a movie whose title page this session already loaded adds nothing to the requests and counts the same', async () => {
  const entries = yearOfWatches();
  const title = await adapter('title/[type]/[id]+api.ts');
  const page = decodeMovieTitleResponse(await (await title(new Request(`${ORIGIN}/api/v2/title/movie/38698`), {type: 'movie', id: '38698'})).json()).title;
  const requests = await serveApi();
  const {insights} = await visit(entries, (client) => client.setQueryData(['v2', 'title', 'movie:38698'], page));
  assert.deepEqual(requests.map((path) => factsIds(path).length), [MAX_FACTS_IDS, MAX_FACTS_IDS, 19]);
  assert.ok(!requests.flatMap(factsIds).includes(38698));
  assert.equal(insights.knownRuntimeMinutes, 1834);
  assert.deepEqual(insights.topGenres.map((genre) => genre.name), ['Action', 'Sci-Fi', 'Drama', 'Adventure', 'Comedy']);
});
