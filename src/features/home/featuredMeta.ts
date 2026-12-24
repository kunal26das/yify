import type {MovieSummary, MovieTitle} from '@/core/domain/catalog';
import {formatRuntime} from '@/core/ui/format';

function present(value: string | null): value is string {
  return value !== null && value.length > 0;
}

export function featuredMetaParts(summary: MovieSummary, details: MovieTitle | null): string[] {
  const own = details !== null && details.key === summary.key ? details : null;
  return [
    summary.year === null ? null : String(summary.year),
    formatRuntime(own?.runtimeMinutes ?? null),
    own?.certification ?? null,
  ].filter(present);
}
