import {createStore, useStore} from '@/core/store/createStore';

export type SearchCommit = (q: string) => void;

export interface SearchRegistration {
  commit: SearchCommit;
  query: string;
  focus: (() => void) | null;
}

const registry = createStore<SearchRegistration | null>({load: () => null, serverState: null});

let focusRequested = false;

export function registerSearchCommit(commit: SearchCommit, details: {query?: string; focus?: () => void} = {}): () => void {
  const registration: SearchRegistration = {commit, query: details.query ?? '', focus: details.focus ?? null};
  registry.set(() => registration);
  return () => registry.set((current) => (current === registration ? null : current));
}

export function commitHeaderQuery(q: string): boolean {
  const registration = registry.get();
  if (registration === null) return false;
  registration.commit(q);
  return true;
}

export function isSearchScreenActive(): boolean {
  return registry.get() !== null;
}

function selectQuery(registration: SearchRegistration | null): string | null {
  return registration === null ? null : registration.query;
}

export function useRegisteredQuery(): string | null {
  return useStore(registry, selectQuery);
}

export function requestSearchFocus(): boolean {
  const focus = registry.get()?.focus ?? null;
  if (focus !== null) {
    focusRequested = false;
    focus();
    return true;
  }
  focusRequested = true;
  return false;
}

export function takeSearchFocusRequest(): boolean {
  const requested = focusRequested;
  focusRequested = false;
  return requested;
}
