import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KEYS} from '@/core/storage/keys';
import type {KeyValueStore} from '@/core/storage/kv';
import {cleanTerm, createRecentSearches, forgetTerm, mergeTerms, RECENT_SEARCH_LIMIT, rememberTerm} from './recentSearches';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStore & {data: Map<string, string>; writes: number} {
  const data = new Map(Object.entries(initial));
  const storage = {
    data,
    writes: 0,
    getString: (key: string) => data.get(key),
    setString: (key: string, value: string) => {
      storage.writes += 1;
      data.set(key, value);
      return true;
    },
    remove: (key: string) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
  return storage;
}

function stored(storage: {data: Map<string, string>}): unknown {
  const text = storage.data.get(KEYS.recentSearches);
  return text === undefined ? undefined : JSON.parse(text);
}

test('the store keeps ten terms, newest first', () => {
  assert.equal(RECENT_SEARCH_LIMIT, 10);
  let terms: string[] = [];
  for (let index = 1; index <= 12; index += 1) terms = rememberTerm(terms, `term ${index}`);
  assert.deepEqual(terms, ['term 12', 'term 11', 'term 10', 'term 9', 'term 8', 'term 7', 'term 6', 'term 5', 'term 4', 'term 3']);
});

test('remembering a term again moves it to the front once, matching case-insensitively and keeping the newest spelling', () => {
  const terms = rememberTerm(['Inception', 'dune', 'Heat'], 'DUNE');
  assert.deepEqual(terms, ['DUNE', 'Inception', 'Heat']);
  assert.deepEqual(rememberTerm(terms, '  inception  '), ['inception', 'DUNE', 'Heat']);
});

test('terms are trimmed, inner spaces collapse, empty terms are ignored and long terms are capped at 100 characters', () => {
  assert.equal(cleanTerm('  dune   part  two '), 'dune part two');
  assert.deepEqual(rememberTerm(['dune'], '   '), ['dune']);
  assert.equal(cleanTerm('x'.repeat(140)).length, 100);
});

test('forgetting removes the matching term in any case', () => {
  assert.deepEqual(forgetTerm(['Dune', 'Heat', 'Alien'], 'heat'), ['Dune', 'Alien']);
  assert.deepEqual(forgetTerm(['Dune'], 'missing'), ['Dune']);
});

test('merging keeps the newer terms first and dedupes across both lists', () => {
  assert.deepEqual(mergeTerms(['Heat', 'dune'], ['Dune', 'Alien', 'heat', 'Up']), ['Heat', 'dune', 'Alien', 'Up']);
});

test('the store persists to v2.search.recent and reads it back on the next start', () => {
  const storage = memoryStorage();
  const first = createRecentSearches(storage);
  assert.deepEqual(first.store.get(), []);
  first.remember('Dune');
  first.remember('Heat');
  first.remember('dune');
  assert.deepEqual(stored(storage), {v: 1, d: {terms: ['dune', 'Heat']}});
  const second = createRecentSearches(storage);
  assert.deepEqual(second.store.get(), ['dune', 'Heat']);
});

test('reading never touches storage before the first get, and a repeated term that changes nothing does not write', () => {
  const storage = memoryStorage({[KEYS.recentSearches]: JSON.stringify({v: 1, d: {terms: ['dune']}})});
  let reads = 0;
  const counting: KeyValueStore = {...storage, getString: (key) => {
    reads += 1;
    return storage.getString(key);
  }};
  const recent = createRecentSearches(counting);
  assert.equal(reads, 0);
  recent.remember('dune');
  assert.equal(reads, 1);
  assert.equal(storage.writes, 0);
});

test('a corrupt or newer stored value starts from an empty list', () => {
  assert.deepEqual(createRecentSearches(memoryStorage({[KEYS.recentSearches]: '{not json'})).store.get(), []);
  assert.deepEqual(createRecentSearches(memoryStorage({[KEYS.recentSearches]: JSON.stringify({v: 2, d: {terms: ['x']}})})).store.get(), []);
  const decoded = createRecentSearches(memoryStorage({[KEYS.recentSearches]: JSON.stringify({v: 1, d: {terms: ['a', 'A', 3, '', 'b']}})}));
  assert.deepEqual(decoded.store.get(), ['a', 'b']);
});

test('clear all empties the list and returns the cleared terms, and undo restores them behind anything searched since', () => {
  const storage = memoryStorage();
  const recent = createRecentSearches(storage);
  for (const term of ['Alien', 'Heat', 'Dune']) recent.remember(term);
  const cleared = recent.clear();
  assert.deepEqual(cleared, ['Dune', 'Heat', 'Alien']);
  assert.deepEqual(recent.store.get(), []);
  assert.deepEqual(stored(storage), {v: 1, d: {terms: []}});
  recent.remember('heat');
  recent.restore(cleared);
  assert.deepEqual(recent.store.get(), ['heat', 'Dune', 'Alien']);
  assert.deepEqual(stored(storage), {v: 1, d: {terms: ['heat', 'Dune', 'Alien']}});
});

test('subscribers hear about real changes only', () => {
  const recent = createRecentSearches(memoryStorage());
  let notified = 0;
  const unsubscribe = recent.store.subscribe(() => {
    notified += 1;
  });
  recent.remember('Dune');
  recent.remember('Dune');
  recent.forget('missing');
  recent.forget('dune');
  unsubscribe();
  assert.equal(notified, 2);
});
