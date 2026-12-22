import type {UseQueryResult} from '@tanstack/react-query';
import {useQueries} from '@tanstack/react-query';
import {useCallback, useMemo} from 'react';
import type {DiaryInsights, InsightsWindow, TitleFacts} from '@/core/domain/insights';
import {diaryInsights, insightYears} from '@/core/domain/insights';
import type {EntryKey, TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import type {DiaryEntry} from '@/core/domain/library';
import type {TitleDetails} from '@/core/domain/title';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {titleQueryOptions} from '@/features/title/public/titleQuery';
import {useDiary} from '../public/diary';

export const INSIGHT_FACT_LIMIT = 60;

export interface DiaryInsightsOptions {
  year?: number | null;
  month?: number | null;
  facts?: boolean;
}

export interface DiaryInsightsResult {
  insights: DiaryInsights;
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
    if (parsed !== null) keys.add(parsed.key);
  }
  return [...keys];
}

export function factsOf(detail: TitleDetails): TitleFacts {
  return {runtimeMinutes: detail.runtimeMinutes, genres: detail.genres.map((genre) => genre.name)};
}

export function useDiaryInsights(period: 'year' | 'month', options: DiaryInsightsOptions = {}): DiaryInsightsResult {
  const entries = useDiary(selectEntries);
  const region = useEffectiveRegion();
  const years = useMemo(() => insightYears(entries), [entries]);
  const today = new Date();
  const year = options.year ?? years[0] ?? today.getFullYear();
  const month = period === 'month' ? options.month ?? today.getMonth() + 1 : null;
  const window = useMemo<InsightsWindow>(() => ({year, month}), [year, month]);
  const withFacts = options.facts !== false;
  const keys = useMemo(() => (withFacts ? insightFactKeys(entries, window) : []), [entries, window, withFacts]);
  const combine = useCallback((results: readonly UseQueryResult<TitleDetails>[]): FactsTable => {
    const table = new Map<EntryKey, TitleFacts>();
    results.forEach((result, index) => {
      const key = keys[index];
      if (key !== undefined && result.data !== undefined) table.set(key, factsOf(result.data));
    });
    return {table, loading: results.some((result) => result.isPending)};
  }, [keys]);
  const facts = useQueries({queries: keys.map((key) => titleQueryOptions(key, region)), combine});
  const insights = useMemo(() => diaryInsights(entries, window, (key) => facts.table.get(key) ?? null), [entries, window, facts]);
  return {insights, years, factsLoading: facts.loading};
}
