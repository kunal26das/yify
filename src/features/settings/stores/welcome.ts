import {readValue, writeValue} from '@/core/storage/json';
import type {WelcomeState} from '@/core/storage/keys';
import {CODECS, KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface WelcomeStoreOptions {
  kv: KeyValueStore;
  now?: () => number;
}

export interface WelcomeStore {
  store: Store<WelcomeState | null>;
  isConfirmed(): boolean;
  confirm(): void;
  subscribe(listener: () => void): () => void;
}

function sameWelcome(a: WelcomeState | null, b: WelcomeState | null): boolean {
  return a?.confirmedAt === b?.confirmedAt;
}

export function createWelcomeStore(options: WelcomeStoreOptions): WelcomeStore {
  const now = options.now ?? (() => Date.now());
  const store = createStore<WelcomeState | null>({
    load: () => readValue(options.kv, KEYS.welcome, CODECS.welcome),
    save: (state) => {
      if (state !== null) writeValue(options.kv, KEYS.welcome, CODECS.welcome, state);
    },
    equals: sameWelcome,
    serverState: null,
  });
  return {
    store,
    isConfirmed: () => store.get() !== null,
    confirm() {
      store.set((current) => current ?? {confirmedAt: new Date(now()).toISOString()});
    },
    subscribe: (listener) => store.subscribe(listener),
  };
}
