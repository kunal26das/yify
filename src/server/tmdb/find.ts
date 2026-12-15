import type {ResolvedTitle} from '@/core/domain/api';
import type {MediaType} from '@/core/domain/keys';
import type {TitleSummary} from '@/core/domain/title';
import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {isUpstreamError} from '@/server/http/upstream';
import type {TmdbRecord} from './dto';
import {resolvedTitle, summary} from './project';
import {findByImdb} from './requests';

function first(results: readonly TmdbRecord[], type: MediaType): TitleSummary | null {
  for (const raw of results) {
    const title = summary(raw, type);
    if (title !== null) return title;
  }
  return null;
}

export async function findMatch(imdbId: string, signal: AbortSignal, budget?: FetchBudget): Promise<Cached<ResolvedTitle> | null> {
  try {
    const found = await findByImdb(imdbId)(signal, budget);
    const title = first(found.value.movie_results, 'movie') ?? first(found.value.tv_results, 'tv');
    return title === null ? null : {value: resolvedTitle(title, imdbId), source: found.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) return null;
    throw error;
  }
}
