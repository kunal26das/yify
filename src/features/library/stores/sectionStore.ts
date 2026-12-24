import type {SyncedStoreAccess} from '@/core/domain/sync/types';
import type {Codec} from '@/core/storage/json';
import {readValue, writeValue} from '@/core/storage/json';
import type {Revisioned} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface SectionStore<S> {
  readonly store: Store<Revisioned<S>>;
  readonly access: SyncedStoreAccess<S>;
  state(): S;
  mutate(change: (state: S) => S): S | null;
}

export interface SectionStoreOptions<S> {
  key: string;
  codec: Codec<Revisioned<S>>;
  empty: () => S;
}

export function createSectionStore<S>(options: SectionStoreOptions<S>): SectionStore<S> {
  const initial: Revisioned<S> = {rev: 0, state: options.empty()};
  const store = createStore<Revisioned<S>>({
    load: () => readValue(kv, options.key, options.codec) ?? {rev: 0, state: options.empty()},
    save: (value) => {
      writeValue(kv, options.key, options.codec, value);
    },
    serverState: initial,
  });

  function mutate(change: (state: S) => S): S | null {
    let changed: S | null = null;
    store.set((previous) => {
      const next = change(previous.state);
      if (next === previous.state) return previous;
      changed = next;
      return {rev: previous.rev + 1, state: next};
    });
    return changed;
  }

  const access: SyncedStoreAccess<S> = {
    read: () => store.get(),
    apply: (state, {dirty}) => store.set((previous) => ({rev: dirty ? previous.rev + 1 : previous.rev, state})),
    subscribe: (listener) => store.subscribe(listener),
    reset: () => store.set((previous) => ({rev: previous.rev + 1, state: options.empty()})),
  };

  return {store, access, state: () => store.get().state, mutate};
}

export function memoizeByState<S extends object, T>(derive: (state: S) => T): (state: S) => T {
  const cache = new WeakMap<S, T>();
  return (state) => {
    const cached = cache.get(state);
    if (cached !== undefined) return cached;
    const value = derive(state);
    cache.set(state, value);
    return value;
  };
}

export function keepsBudget<S>(next: S, current: S, bytes: (state: S) => number, budgetBytes: number): boolean {
  const size = bytes(next);
  return size <= budgetBytes || size <= bytes(current);
}
