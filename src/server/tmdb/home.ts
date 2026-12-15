import type {HeroItem, HomeResponse, Rail, RailId} from '@/core/domain/api';
import type {RegionCode} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import {clock, utcDate} from '@/server/http/clock';
import type {Cached, CachedSource} from '@/server/http/lastGood';
import {combineSources} from '@/server/http/lastGood';
import {startCutoff} from '@/server/http/pool';
import type {FetchBudget} from '@/server/http/upstream';
import {UpstreamError} from '@/server/http/upstream';
import type {TmdbListDto} from './dto';
import {summaries} from './project';
import type {TmdbCall} from './requests';
import {discoverList, movieList, titleVideos, trending, tvList} from './requests';
import {selectVideos} from './trailer';

export const HOME_ASSEMBLY_MS = 12_000;
export const HERO_CANDIDATES = 10;
export const HERO_SIZE = 5;
export const RAIL_SIZE = 20;
export const RANKED_SIZE = 10;
export const MIN_RAIL_ITEMS = 8;
export const HOME_FAILURE_RAILS = 4;

interface RailPlan {
  id: RailId;
  kind: Rail['kind'];
  call: TmdbCall<TmdbListDto>;
  size: number;
  minimum: number;
}

export interface HomeResult {
  body: HomeResponse;
  source: CachedSource;
  pending: boolean;
}

type Outcome<T> = {state: 'done'; value: Cached<T>} | {state: 'failed'} | {state: 'pending'};

export function streamingNowQuery(region: RegionCode, today: string): Record<string, string> {
  return {
    'page': '1',
    'primary_release_date.lte': today,
    'sort_by': 'primary_release_date.desc',
    'vote_count.gte': '20',
    'watch_region': region,
    'with_watch_monetization_types': 'flatrate',
  };
}

export function railPlans(region: RegionCode, today: string): RailPlan[] {
  return [
    {id: 'trending', kind: 'ranked', call: trending('week'), size: RANKED_SIZE, minimum: 1},
    {id: 'popular-movies', kind: 'posters', call: movieList('popular', region), size: RAIL_SIZE, minimum: 1},
    {id: 'in-theaters', kind: 'posters', call: movieList('now_playing', region), size: RAIL_SIZE, minimum: MIN_RAIL_ITEMS},
    {id: 'streaming-now', kind: 'posters', call: discoverList('movie', streamingNowQuery(region, today)), size: RAIL_SIZE, minimum: MIN_RAIL_ITEMS},
    {id: 'popular-tv', kind: 'posters', call: tvList('popular'), size: RAIL_SIZE, minimum: 1},
    {id: 'acclaimed', kind: 'posters', call: movieList('top_rated', null), size: RAIL_SIZE, minimum: 1},
    {id: 'new-episodes', kind: 'posters', call: tvList('on_the_air'), size: RAIL_SIZE, minimum: 1},
  ];
}

function settle<T>(work: Promise<Cached<T>>): {promise: Promise<void>; outcome: () => Outcome<T>} {
  let outcome: Outcome<T> = {state: 'pending'};
  const promise = work.then(
    (value) => {
      outcome = {state: 'done', value};
    },
    () => {
      outcome = {state: 'failed'};
    },
  );
  return {promise, outcome: () => outcome};
}

export function heroCandidates(list: TmdbListDto): TitleSummary[] {
  return summaries(list.results, null, Number.MAX_SAFE_INTEGER)
    .filter((title) => title.posterPath !== null && title.backdropPath !== null)
    .slice(0, HERO_CANDIDATES);
}

export function pickHero(candidates: readonly TitleSummary[], trailers: readonly (HeroItem['trailer'])[]): HeroItem[] {
  const items = candidates.map((title, index): HeroItem => ({...title, trailer: trailers[index] ?? null}));
  const withTrailer = items.filter((item) => item.trailer !== null);
  const without = items.filter((item) => item.trailer === null);
  return [...withTrailer, ...without].slice(0, HERO_SIZE);
}

async function loadHero(signal: AbortSignal, budget: FetchBudget | undefined, sources: CachedSource[]): Promise<HeroItem[]> {
  const list = await trending('day')(signal, budget);
  sources.push(list.source);
  const candidates = heroCandidates(list.value);
  const trailers = await Promise.all(candidates.map(async (title) => {
    try {
      const videos = await titleVideos(title.type, title.id)(signal, budget);
      sources.push(videos.source);
      return selectVideos(videos.value.results, title.originalLanguage).trailer;
    } catch {
      return null;
    }
  }));
  return pickHero(candidates, trailers);
}

export async function loadHome(region: RegionCode, signal: AbortSignal, budget?: FetchBudget): Promise<HomeResult> {
  const today = utcDate(clock().now());
  const heroSources: CachedSource[] = [];
  const hero = settle(loadHero(signal, budget, heroSources).then((items) => ({value: items, source: combineSources(heroSources)})));
  const plans = railPlans(region, today);
  const rails = plans.map((plan) => settle(plan.call(signal, budget)));
  const cutoff = startCutoff(HOME_ASSEMBLY_MS);
  try {
    await Promise.race([Promise.all([hero.promise, ...rails.map((rail) => rail.promise)]), cutoff.reached]);
  } finally {
    cutoff.cancel();
  }
  const sources: CachedSource[] = [];
  let pending = false;
  let failedRails = 0;
  const output: Rail[] = [];
  plans.forEach((plan, index) => {
    const outcome = rails[index].outcome();
    if (outcome.state !== 'done') {
      if (outcome.state === 'pending') pending = true;
      else failedRails += 1;
      return;
    }
    sources.push(outcome.value.source);
    const type = plan.id === 'popular-tv' || plan.id === 'new-episodes' ? 'tv' : plan.id === 'trending' ? null : 'movie';
    const items = summaries(outcome.value.value.results, type, plan.size);
    if (items.length < plan.minimum) return;
    output.push({id: plan.id, kind: plan.kind, items});
  });
  const heroOutcome = hero.outcome();
  if (heroOutcome.state === 'pending') pending = true;
  if (heroOutcome.state === 'done') sources.push(heroOutcome.value.source);
  if (heroOutcome.state === 'failed' && failedRails >= HOME_FAILURE_RAILS) throw new UpstreamError('unavailable', null, null);
  const body: HomeResponse = {
    v: 2,
    region,
    generatedAt: new Date(clock().now()).toISOString(),
    hero: heroOutcome.state === 'done' ? heroOutcome.value.value : [],
    rails: output,
  };
  return {body, source: combineSources(sources), pending};
}
