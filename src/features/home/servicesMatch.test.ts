import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TitleKey} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import type {Provider, RegionAvailability} from '@/core/domain/providers';
import type {AvailabilityLookup} from './servicesMatch';
import {availabilityEntries, matchWatchlist, sameEntries, serviceNames, serviceProvider, titleKeysOf, WATCHLIST_AVAILABILITY_LIMIT} from './servicesMatch';

const NETFLIX: Provider = {id: 8, name: 'Netflix', logoPath: '/netflix12.jpg', priority: 1};
const PRIME: Provider = {id: 119, name: 'Amazon Prime Video', logoPath: '/prime1234.jpg', priority: 2};
const HOTSTAR: Provider = {id: 2336, name: 'JioHotstar', logoPath: '/hotstar12.jpg', priority: 3};
const RENTAL: Provider = {id: 2, name: 'Apple TV Store', logoPath: '/appletv12.jpg', priority: 0};

function availability(offers: Partial<RegionAvailability['offers']>): RegionAvailability {
  return {region: 'IN', offers: {stream: [], free: [], ads: [], rent: [], buy: [], ...offers}, link: null, attribution: 'JustWatch'};
}

function entry(key: string, addedAt: number): LibraryEntry {
  return {key: key as LibraryEntry['key'], addedAt, snapshot: {title: key, year: 2024, posterPath: null, slug: key}};
}

function lookup(byKey: Record<string, RegionAvailability | null>, rest: Partial<AvailabilityLookup> = {}): AvailabilityLookup {
  return {byKey: new Map(Object.entries(byKey) as [TitleKey, RegionAvailability | null][]), pending: 0, failed: 0, updatedAt: 1_000, ...rest};
}

test('the best streaming offer from my services wins; with no services any streaming provider counts', () => {
  const offers = availability({stream: [HOTSTAR], ads: [PRIME], rent: [RENTAL], buy: [NETFLIX]});
  assert.equal(serviceProvider(offers, [2336]), HOTSTAR);
  assert.equal(serviceProvider(offers, [119, 2336]), PRIME);
  assert.equal(serviceProvider(offers, [8]), null);
  assert.equal(serviceProvider(offers, []), PRIME);
  assert.equal(serviceProvider(availability({rent: [RENTAL]}), []), null);
  assert.equal(serviceProvider(null, [8]), null);
  assert.equal(serviceProvider(undefined, [8]), null);
});

test('service names follow my order and skip ids missing from the catalog', () => {
  assert.deepEqual(serviceNames([2336, 8, 999], [NETFLIX, PRIME, HOTSTAR]), ['JioHotstar', 'Netflix']);
});

test('only the 50 most recently added title entries are looked up', () => {
  const entries = [entry('legacy:42', 10_000), ...Array.from({length: 60}, (_, index) => entry(`movie:${index + 1}`, index))];
  const picked = availabilityEntries(entries);
  assert.equal(picked.length, WATCHLIST_AVAILABILITY_LIMIT);
  assert.equal(picked[0].key, 'movie:60');
  assert.equal(picked.at(-1)?.key, 'movie:11');
  assert.deepEqual(titleKeysOf(picked.slice(0, 2)), ['movie:60', 'movie:59']);
  assert.equal(sameEntries(picked, availabilityEntries(entries)), true);
  assert.equal(sameEntries(picked, picked.slice(1)), false);
});

test('watchlist entries on my services carry the provider used for the card badge', () => {
  const entries = [entry('movie:603', 3), entry('tv:1399', 2), entry('movie:299536', 1)];
  const result = matchWatchlist(entries, lookup({'movie:603': availability({stream: [NETFLIX]}), 'tv:1399': availability({free: [HOTSTAR]}), 'movie:299536': null}), [8]);
  assert.deepEqual(result.matches.map((match) => [match.key, match.provider.name]), [['movie:603', 'Netflix']]);
  assert.equal(result.providers.get('movie:603'), NETFLIX);
  assert.equal(result.status, 'ready');
  assert.equal(result.updatedAt, 1_000);
  assert.equal(matchWatchlist(entries, lookup({}, {pending: 3}), [8]).status, 'loading');
  assert.equal(matchWatchlist(entries, lookup({}, {failed: 3}), [8]).status, 'error');
  assert.equal(matchWatchlist(entries, lookup({'movie:603': availability({stream: [NETFLIX]})}, {failed: 2}), [8]).status, 'ready');
});
