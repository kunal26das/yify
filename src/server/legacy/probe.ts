import {fetchJson} from '@/server/http/fetchJson';
import type {FetchBudget} from '@/server/http/upstream';
import {classifyLegacy, legacyApiBaseUrl} from './yts/client';
import {parseYtsResponse} from './yts/dto';

export const LEGACY_PROBE_TIMEOUT_MS = 3000;

export async function probeLegacy(signal: AbortSignal, budget?: FetchBudget, timeoutMs: number = LEGACY_PROBE_TIMEOUT_MS): Promise<boolean> {
  try {
    const {body} = await fetchJson({
      url: `${legacyApiBaseUrl()}/list_movies.json?limit=1`,
      host: 'legacy',
      timeoutMs,
      signal,
      budget,
      classify: classifyLegacy,
    });
    parseYtsResponse(body, 'list_movies.json');
    return true;
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  }
}
