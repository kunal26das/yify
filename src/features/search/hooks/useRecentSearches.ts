import {kv} from '@/core/storage/kv';
import {useStore} from '@/core/store/createStore';
import {createRecentSearches} from '../recentSearches';

const recentSearches = createRecentSearches(kv);

function allTerms(terms: readonly string[]): readonly string[] {
  return terms;
}

export function useRecentSearches(): readonly string[] {
  return useStore(recentSearches.store, allTerms);
}

export function rememberSearch(term: string): void {
  recentSearches.remember(term);
}

export function forgetSearch(term: string): void {
  recentSearches.forget(term);
}

export function clearRecentSearches(): readonly string[] {
  return recentSearches.clear();
}

export function restoreRecentSearches(terms: readonly string[]): void {
  recentSearches.restore(terms);
}
