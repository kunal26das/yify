import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {TitleKey} from '@/core/domain/keys';
import type {LibraryEntry} from '@/core/domain/library';
import type {Provider, RegionCode} from '@/core/domain/providers';
import {React, act, createKit, render} from '../../../core/ui/testing/kit.mts';

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

interface AvailabilityBody {
  keys: TitleKey[];
  region: RegionCode;
}

type RegionStore = ReturnType<typeof regionStore>;

const originalFetch = globalThis.fetch;
const cleanups: (() => void)[] = [];
const NETFLIX: Provider = {id: 8, name: 'Netflix', logoPath: '/netflix.jpg', priority: 1};
const ENTRIES: LibraryEntry[] = [
  {key: 'movie:603', addedAt: 2, snapshot: {title: 'The Matrix', year: 1999, posterPath: null, slug: 'the-matrix'}},
  {key: 'movie:604', addedAt: 1, snapshot: {title: 'The Matrix Reloaded', year: 2003, posterPath: null, slug: 'the-matrix-reloaded'}},
];

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function regionStore() {
  let resolved: RegionCode | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    module: {
      useEffectiveRegion: () => React.useSyncExternalStore(subscribe, () => resolved ?? 'US'),
      useResolvedRegion: () => React.useSyncExternalStore(subscribe, () => resolved),
    },
    resolve(code: RegionCode) {
      resolved = code;
      for (const listener of [...listeners]) listener();
    },
  };
}

function recordAvailability(): AvailabilityBody[] {
  const bodies: AvailabilityBody[] = [];
  globalThis.fetch = (input, init) => {
    const body: AvailabilityBody = JSON.parse(init!.body as string);
    bodies.push(body);
    const offers = {stream: [NETFLIX], free: [], ads: [], rent: [], buy: []};
    const items = Object.fromEntries(body.keys.map((key) => [key, {region: body.region, offers, link: null, attribution: 'JustWatch'}]));
    return Promise.resolve(new Response(JSON.stringify({v: 2, region: body.region, items, failed: []}), {status: 200, headers: {'content-type': 'application/json'}}));
  };
  return bodies;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let round = 0; round < 6; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function mount<Module, Name extends keyof Module>(file: string, exportName: Name, region: RegionStore, read: (hook: Module[Name]) => string) {
  const kit = createKit();
  const mod = kit.load<Module>(file, {
    '@/features/settings/public/region': region.module,
    '@/features/settings/public/streaming': {useMyServices: () => [8]},
    '@/features/library/public/watchlist': {useWatchlist: <Selected,>(select: (entries: readonly LibraryEntry[]) => Selected) => select(ENTRIES)},
  });
  const hook = mod[exportName];
  function Probe() {
    return React.createElement('Text', null, read(hook));
  }
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(Probe)));
  cleanups.push(() => {
    view.unmount();
    client.clear();
  });
  return () => view.root.findByType('Text').props.children;
}

test('the library marks watchlist titles on services only once the region is resolved, and only for that region', async () => {
  const bodies = recordAvailability();
  const region = regionStore();
  const text = mount<typeof import('@/features/library/hooks/useWatchlistServices'), 'useWatchlistServices'>('src/features/library/hooks/useWatchlistServices.ts', 'useWatchlistServices', region, (hook) => {
    const result = hook(ENTRIES);
    return ENTRIES.map((entry) => (result.onServices(entry.key) ? 'on' : 'off')).join(',');
  });
  await settle();
  assert.deepEqual<AvailabilityBody[]>(bodies, []);
  assert.equal(text(), 'off,off');
  region.resolve('IN');
  await settle();
  assert.deepEqual(bodies.map((body) => body.region), ['IN']);
  assert.equal(text(), 'on,on');
});
