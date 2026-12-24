import {readValue, writeValue} from './json';
import {CATALOG_EPOCH, CODECS, KEY_PREFIXES, KEYS} from './keys';
import type {KeyValueStore} from './kv';

const CLEARED_PREFIXES: readonly string[] = [KEY_PREFIXES.library, KEY_PREFIXES.syncState, KEY_PREFIXES.stash, KEY_PREFIXES.cache];
const CLEARED_KEYS: readonly string[] = [KEYS.migration];

export function applyCatalogEpoch(store: KeyValueStore): boolean {
  const current = readValue(store, KEYS.catalogEpoch, CODECS.catalogEpoch);
  if (current !== null && current >= CATALOG_EPOCH) return false;
  for (const key of store.keys()) {
    if (CLEARED_KEYS.includes(key) || CLEARED_PREFIXES.some((prefix) => key.startsWith(prefix))) store.remove(key);
  }
  writeValue(store, KEYS.catalogEpoch, CODECS.catalogEpoch, CATALOG_EPOCH);
  return true;
}
