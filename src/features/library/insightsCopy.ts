import type {DiaryInsights} from '@/core/domain/insights';
import {monthName} from './diaryView';

export const INSIGHTS_LOCKED = 'Unlock your year in review with Plus';
export const SEE_PLUS = 'See Plus';
export const SEE_INSIGHTS = 'See insights';
export const INSIGHTS_HREF = '/library/watched?view=insights';

export function formatHours(minutes: number): string {
  const hours = minutes / 60;
  if (hours === 0) return '0';
  if (hours < 10) return (Math.round(hours * 10) / 10).toLocaleString('en-US');
  return Math.round(hours).toLocaleString('en-US');
}

export function formatAverage(average: number | null): string {
  if (average === null) return '–';
  return (Math.round(average * 10) / 10).toLocaleString('en-US', {minimumFractionDigits: 1, maximumFractionDigits: 1});
}

export function titlesLabel(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'title' : 'titles'}`;
}

export function monthBarLabel(month: number, count: number): string {
  return `${monthName(month)}: ${titlesLabel(count)}`;
}

export function loggedInYear(count: number, year: number): string {
  return `You've logged ${titlesLabel(count)} in ${year}`;
}

export function yearSoFar(year: number): string {
  return `Your ${year} so far`;
}

export function emptyYear(year: number): string {
  return `No watches logged in ${year}`;
}

export interface StatTile {
  label: string;
  value: string;
  locked: boolean;
}

export function statTiles(insights: DiaryInsights, access: 'full' | 'teaser'): StatTile[] {
  const locked = access === 'teaser';
  return [
    {label: 'Titles watched', value: insights.watches.toLocaleString('en-US'), locked: false},
    {label: 'Hours watched', value: formatHours(insights.knownRuntimeMinutes), locked},
    {label: 'Average rating', value: insights.averageRating === null ? '–' : `★ ${formatAverage(insights.averageRating)}`, locked},
    {label: 'Movies', value: insights.movies.toLocaleString('en-US'), locked},
    {label: 'TV shows', value: insights.tvShows.toLocaleString('en-US'), locked},
  ];
}

export function parseInsightsYear(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) return null;
  return Number(value);
}
