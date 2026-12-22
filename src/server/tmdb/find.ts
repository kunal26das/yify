import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import {isUpstreamError} from '@/server/http/upstream';
import type {FoundTitle} from './project';
import {foundTitle} from './project';
import {findByImdb} from './requests';

export async function findTitle(imdbId: string, signal: AbortSignal, budget?: FetchBudget): Promise<Cached<FoundTitle> | null> {
  try {
    const found = await findByImdb(imdbId)(signal, budget);
    const title = foundTitle(found.value);
    return title === null ? null : {value: title, source: found.source};
  } catch (error) {
    if (isUpstreamError(error, 'not_found')) return null;
    throw error;
  }
}
