import type {KeyValueStore} from '@/core/storage/kv';

export interface AlertStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
}

export function prefixedStore(store: KeyValueStore, prefix: string): AlertStore {
  return {
    getString: (key) => store.getString(prefix + key),
    set: (key, value) => {
      store.setString(prefix + key, value);
    },
    delete: (key) => store.remove(prefix + key),
  };
}
