import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {Release} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {React, act, createKit, render} from '../../../core/ui/testing/kit.mts';
import FIXTURE from '../../../server/fixtures/v2/releases.movie.38698.json' with {type: 'json'};

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const originalFetch = globalThis.fetch;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  globalThis.fetch = originalFetch;
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function setup({hydrated}: {hydrated: boolean}) {
  const requests: string[] = [];
  globalThis.fetch = (input) => {
    requests.push(new URL(String(input)).pathname);
    return Promise.resolve(new Response(JSON.stringify(FIXTURE), {status: 200, headers: {'content-type': 'application/json'}}));
  };
  const state = {hydrated};
  const kit = createKit();
  const {useReleases} = kit.load<typeof import('@/features/title/hooks/useReleases')>('src/features/title/hooks/useReleases.ts', {
    '@/core/ui/layout/useWindowClass': {useHydrated: () => state.hydrated},
  });
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const seen: (readonly Release[])[] = [];
  function Probe({titleKey}: {titleKey: TitleKey}) {
    seen.push(useReleases(titleKey));
    return null;
  }
  const element = (titleKey: TitleKey) => React.createElement(QueryClientProvider, {client}, React.createElement(Probe, {titleKey}));
  const view = render(element('movie:38698'));
  cleanups.push(async () => {
    view.unmount();
    await client.cancelQueries();
    client.clear();
  });
  return {state, seen, requests, rerender: (titleKey: TitleKey) => act(() => view.update(element(titleKey)))};
}

test('releases are never requested before hydration, so the server render and the hydration render have no qualities', async () => {
  const {state, seen, requests, rerender} = setup({hydrated: false});
  await settle();
  assert.deepEqual(requests, []);
  assert.ok(seen.length > 0 && seen.every((releases) => releases.length === 0));
  state.hydrated = true;
  rerender('movie:38698');
  await settle();
  assert.deepEqual(requests, ['/api/v2/title/movie/38698/releases']);
  assert.deepEqual(seen.at(-1)!.map((release) => release.quality), FIXTURE.releases.map((release) => release.quality));
});

test('a show never asks for releases, and an empty answer keeps one stable empty list', async () => {
  const {seen, requests, rerender} = setup({hydrated: true});
  await settle();
  assert.deepEqual(requests, ['/api/v2/title/movie/38698/releases']);
  rerender('tv:910001');
  await settle();
  rerender('tv:910001');
  assert.deepEqual(requests, ['/api/v2/title/movie/38698/releases']);
  const shown = seen.slice(-2);
  assert.equal(shown[0].length, 0);
  assert.equal(shown[0], shown[1]);
});
