import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Paged} from '@/core/domain/search';
import {initialField, markSent, reconcileField, urlQuery} from './liveSearch';
import type {InfiniteQueryView} from './results';
import {NO_ANNOUNCEMENT, nextAnnouncement, resultsState} from './results';
import {enteredFromAnotherTab, shouldFocusOnEntry} from './searchFocus';

test('the field keeps keystrokes typed after a send until the URL catches up', () => {
  let field = initialField('dune');
  field = {...field, text: 'dune p'};
  field = markSent(field, 'dune p');
  field = {...field, text: 'dune pa'};
  field = markSent(field, 'dune pa');
  field = {...field, text: 'dune par'};
  field = reconcileField(field, 'dune p');
  assert.deepEqual(field, {text: 'dune par', source: 'dune p', pending: ['dune pa']});
  field = reconcileField(field, 'dune pa');
  assert.deepEqual(field, {text: 'dune par', source: 'dune pa', pending: []});
  field = reconcileField(field, 'arrival');
  assert.deepEqual(field, {text: 'arrival', source: 'arrival', pending: []});
});

test('a detached field keeps its text and forgets pending echoes', () => {
  let field = markSent({...initialField('dune'), text: 'dunes'}, 'dunes');
  field = reconcileField(field, null);
  assert.deepEqual(field, {text: 'dunes', source: null, pending: []});
  assert.deepEqual(reconcileField(field, 'dunes'), {text: 'dunes', source: 'dunes', pending: []});
});

test('sending what the URL already holds adds no pending echo, and sent values use the URL form', () => {
  const field = initialField('dune');
  assert.equal(markSent(field, 'dune'), field);
  assert.equal(urlQuery('a\u0007b'), 'ab');
  assert.equal(urlQuery('x'.repeat(140)).length, 100);
  assert.deepEqual(markSent(initialField(null), 'a\u0007b').pending, ['ab']);
});

function query(extra: Partial<InfiniteQueryView<Paged<string>>> = {}): InfiniteQueryView<Paged<string>> {
  return {
    data: undefined,
    isError: false,
    isPlaceholderData: false,
    fetchStatus: 'idle',
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isRefetchError: false,
    fetchNextPage: () => undefined,
    refetch: () => undefined,
    ...extra,
  };
}

const PAGE: Paged<string> = {v: 2, page: 1, totalPages: 3, totalResults: 41, results: ['a', 'b']};

test('results settle only for real data, never for placeholders or while disabled', () => {
  const options = {key: 'all:dune', enabled: true, items: ['a', 'b']};
  assert.equal(resultsState(query({fetchStatus: 'fetching'}), options).status, 'loading');
  assert.equal(resultsState(query({fetchStatus: 'paused'}), options).status, 'offline');
  assert.equal(resultsState(query({isError: true}), options).status, 'error');
  const ready = resultsState(query({data: {pages: [PAGE]}, hasNextPage: true}), options);
  assert.deepEqual([ready.status, ready.settledKey, ready.total, ready.hasMore], ['ready', 'all:dune', 41, true]);
  const placeholder = resultsState(query({data: {pages: [PAGE]}, isPlaceholderData: true, hasNextPage: true, isRefetchError: true}), options);
  assert.deepEqual([placeholder.settledKey, placeholder.placeholder, placeholder.hasMore, placeholder.refreshFailed], [null, true, false, false]);
  const idle = resultsState(query({data: {pages: [PAGE]}}), {...options, enabled: false});
  assert.deepEqual([idle.status, idle.settledKey, idle.items.length], ['idle', null, 0]);
});

test('an announcement changes only when the settled key changes', () => {
  const first = nextAnnouncement(NO_ANNOUNCEMENT, 'all:dune', '2 results', 2);
  assert.deepEqual(first, {key: 'all:dune', text: '2 results', count: 2});
  assert.equal(nextAnnouncement(first, 'all:dune', '3 results', 3), first);
  assert.equal(nextAnnouncement(first, null, '', 0), NO_ANNOUNCEMENT);
  assert.equal(nextAnnouncement(NO_ANNOUNCEMENT, null, '', 0), NO_ANNOUNCEMENT);
});

test('entry focus: requests always focus, tab presses and first entry focus on compact and medium only', () => {
  assert.equal(shouldFocusOnEntry({requested: true, tabPressed: false, firstEntryInApp: false, windowClass: 'expanded'}), true);
  assert.equal(shouldFocusOnEntry({requested: false, tabPressed: true, firstEntryInApp: false, windowClass: 'compact'}), true);
  assert.equal(shouldFocusOnEntry({requested: false, tabPressed: false, firstEntryInApp: true, windowClass: 'medium'}), true);
  assert.equal(shouldFocusOnEntry({requested: false, tabPressed: true, firstEntryInApp: false, windowClass: 'expanded'}), false);
  assert.equal(shouldFocusOnEntry({requested: false, tabPressed: true, firstEntryInApp: false, windowClass: null}), false);
  assert.equal(shouldFocusOnEntry({requested: false, tabPressed: false, firstEntryInApp: false, windowClass: 'compact'}), false);
  assert.equal(enteredFromAnotherTab(undefined), false);
  assert.equal(enteredFromAnotherTab({index: 1, routes: [{}, {state: {}}]}), false);
  assert.equal(enteredFromAnotherTab({index: 1, routes: [{state: {}}, {}]}), true);
});
