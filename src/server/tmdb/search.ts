import type {Paged, SearchResult, SearchType} from '@/core/domain/search';
import type {Cached} from '@/server/http/lastGood';
import type {FetchBudget} from '@/server/http/upstream';
import type {TmdbListDto} from './dto';
import {record} from './dto';
import {mediaTypeOf, page, personSummary, summary} from './project';
import {searchList} from './requests';

export const SEARCH_PAGE_SIZE = 20;

const ENDPOINTS: Readonly<Record<SearchType, 'multi' | 'movie' | 'tv' | 'person'>> = {all: 'multi', movie: 'movie', tv: 'tv', person: 'person'};

export function searchResults(list: TmdbListDto, type: SearchType): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  for (const value of list.results) {
    const raw = record(value);
    if (raw === null) continue;
    const kind = type === 'person' ? 'person' : type === 'all' ? raw.media_type : type;
    let item: SearchResult | null = null;
    if (kind === 'person') {
      const person = personSummary(raw);
      item = person === null ? null : {kind: 'person', person};
    } else {
      const mediaType = mediaTypeOf({media_type: kind}, null);
      const title = mediaType === null ? null : summary(raw, mediaType);
      item = title === null ? null : {kind: 'title', title};
    }
    if (item === null) continue;
    const key = item.kind === 'person' ? item.person.key : item.title.key;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
    if (results.length >= SEARCH_PAGE_SIZE) break;
  }
  return results;
}

export async function loadSearch(q: string, type: SearchType, pageNumber: number, signal: AbortSignal,
  budget?: FetchBudget): Promise<Cached<Paged<SearchResult>>> {
  const list = await searchList(ENDPOINTS[type], q, pageNumber)(signal, budget);
  return {value: page(list.value, searchResults(list.value, type), pageNumber), source: list.source};
}
