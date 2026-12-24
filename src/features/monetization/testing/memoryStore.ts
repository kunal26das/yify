import type {KeyValueStore} from '@/core/storage/kv';

export interface MemoryStore extends KeyValueStore {
  readonly data: Map<string, string>;
}

export function memoryStore(entries: Record<string, string> = {}): MemoryStore {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getString: (key) => data.get(key),
    setString: (key, value) => {
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
}
