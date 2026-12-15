import {LIMITS} from '@/core/domain/library';
import {readValue, writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export const RECENT_SEARCH_LIMIT = LIMITS.recentSearches;
export const MAX_TERM_LENGTH = 100;

export interface RecentSearches {
  store: Store<readonly string[]>;
  remember(term: string): void;
  forget(term: string): void;
  clear(): readonly string[];
  restore(terms: readonly string[]): void;
}

const NO_TERMS: readonly string[] = [];

export function cleanTerm(term: string): string {
  return Array.from(term.trim().replace(/\s+/g, ' ')).slice(0, MAX_TERM_LENGTH).join('').trim();
}

function folded(term: string): string {
  return term.toLowerCase();
}

export function mergeTerms(newer: readonly string[], older: readonly string[]): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const term of [...newer, ...older]) {
    if (merged.length === RECENT_SEARCH_LIMIT) break;
    const clean = cleanTerm(term);
    if (clean.length === 0 || seen.has(folded(clean))) continue;
    seen.add(folded(clean));
    merged.push(clean);
  }
  return merged;
}

export function rememberTerm(terms: readonly string[], term: string): string[] {
  const clean = cleanTerm(term);
  if (clean.length === 0) return [...terms];
  return mergeTerms([clean], terms);
}

export function forgetTerm(terms: readonly string[], term: string): string[] {
  const target = folded(cleanTerm(term));
  return terms.filter((item) => folded(item) !== target);
}

function sameTerms(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((term, index) => term === b[index]);
}

export function createRecentSearches(storage: KeyValueStore): RecentSearches {
  const store = createStore<readonly string[]>({
    load: () => readValue(storage, KEYS.recentSearches, CODECS.recentSearches)?.terms ?? NO_TERMS,
    save: (terms) => {
      writeValue(storage, KEYS.recentSearches, CODECS.recentSearches, {terms: [...terms]});
    },
    equals: sameTerms,
    serverState: NO_TERMS,
  });
  return {
    store,
    remember: (term) => store.set((terms) => rememberTerm(terms, term)),
    forget: (term) => store.set((terms) => forgetTerm(terms, term)),
    clear: () => {
      const previous = store.get();
      store.set(() => NO_TERMS);
      return previous;
    },
    restore: (terms) => store.set((current) => mergeTerms(current, terms)),
  };
}
