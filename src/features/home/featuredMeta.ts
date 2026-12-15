import type {TitleDetails, TitleSummary, TvDetails} from '@/core/domain/title';
import {formatRuntime, yearSpan} from '@/core/ui/format';
import {HOME_COPY} from './copy';

const ONGOING_STATUSES: ReadonlySet<string> = new Set(['Returning Series', 'In Production', 'Planned', 'Pilot']);

function present(value: string | null): value is string {
  return value !== null && value.length > 0;
}

function lastAirYear(details: TvDetails): number | null {
  const year = details.lastAirDate === null ? Number.NaN : Number(details.lastAirDate.slice(0, 4));
  return Number.isInteger(year) && year > 0 ? year : null;
}

function tvYears(year: number | null, details: TvDetails | null): string | null {
  if (year === null) return null;
  if (details === null) return String(year);
  if (details.inProduction || ONGOING_STATUSES.has(details.status)) return `${year}–`;
  return yearSpan(year, lastAirYear(details));
}

export function featuredMetaParts(summary: TitleSummary, details: TitleDetails | null): string[] {
  const own = details !== null && details.key === summary.key ? details : null;
  if (summary.type === 'tv') {
    return [tvYears(summary.year, own?.type === 'tv' ? own : null), HOME_COPY.tvMeta].filter(present);
  }
  const movie = own?.type === 'movie' ? own : null;
  return [
    summary.year === null ? null : String(summary.year),
    formatRuntime(movie?.runtimeMinutes ?? null),
    movie?.certification ?? null,
  ].filter(present);
}
