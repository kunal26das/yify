import type {UseQueryResult} from '@tanstack/react-query';
import {useQueries} from '@tanstack/react-query';
import {useCallback, useMemo} from 'react';
import type {MovieTitle} from '@/core/domain/catalog';
import type {DiaryInsights, InsightsWindow, TitleFacts} from '@/core/domain/insights';
import {diaryInsights, insightYears} from '@/core/domain/insights';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {DiaryEntry} from '@/core/domain/library';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {movieQueryOptions} from '@/features/title/public/titleQuery';
import {useDiary} from '../public/diary';
import {clock} from '../stores/clock';

export const INSIGHT_FACT_LIMIT = 60;

export interface DiaryInsightsOptions {
  year?: number | null;
  month?: number | null;
  facts?: boolean;
}

export interface DiaryInsightsResult {
  insights: DiaryInsights | null;
  years: readonly number[];
  factsLoading: boolean;
}

interface FactsTable {
  table: ReadonlyMap<EntryKey, TitleFacts>;
  loading: boolean;
}

function selectEntries(entries: readonly DiaryEntry[]): readonly DiaryEntry[] {
  return entries;
}

export function insightFactKeys(entries: readonly DiaryEntry[], window: InsightsWindow): TitleKey[] {
  const prefix = window.month === undefined || window.month === null
    ? `${window.year}-`
    : `${window.year}-${String(window.month).padStart(2, '0')}-`;
  const keys = new Set<TitleKey>();
  for (const entry of entries) {
    if (keys.size >= INSIGHT_FACT_LIMIT) break;
    if (entry.watchedOn === null || !entry.watchedOn.startsWith(prefix)) continue;
    const parsed = parseTitleKey(entry.key);
    if (parsed !== null && parsed.type === 'movie') keys.add(parsed.key);
  }
  return [...keys];
}

export function factsOf(movie: MovieTitle): TitleFacts {
  return {runtimeMinutes: movie.runtimeMinutes, genres: movie.genres.map((genre) => genre.name)};
}

export function useDiaryInsights(period: 'year' | 'month', options: DiaryInsightsOptions = {}): DiaryInsightsResult {
  const entries = useDiary(selectEntries);
  const years = useMemo(() => insightYears(entries), [entries]);
  const today = useHydrated() ? new Date(clock.now()) : null;
  const year = options.year ?? years[0] ?? today?.getFullYear() ?? null;
  const month = period === 'month' ? options.month ?? (today === null ? null : today.getMonth() + 1) : null;
  const window = useMemo<InsightsWindow | null>(() => (year === null ? null : {year, month}), [year, month]);
  const withFacts = options.facts !== false;
  const keys = useMemo(() => (withFacts && window !== null ? insightFactKeys(entries, window) : []), [entries, window, withFacts]);
  const combine = useCallback((results: readonly UseQueryResult<MovieTitle>[]): FactsTable => {
    const table = new Map<EntryKey, TitleFacts>();
    results.forEach((result, index) => {
      const key = keys[index];
      if (key !== undefined && result.data !== undefined) table.set(key, factsOf(result.data));
    });
    return {table, loading: results.some((result) => result.isPending)};
  }, [keys]);
  const facts = useQueries({queries: keys.map((key) => movieQueryOptions(key)), combine});
  const insights = useMemo(() => (window === null ? null : diaryInsights(entries, window, (key) => facts.table.get(key) ?? null)), [entries, window, facts]);
  return {insights, years, factsLoading: facts.loading};
}
