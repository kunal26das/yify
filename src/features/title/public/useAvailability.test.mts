import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {TitleKey} from '@/core/domain/keys';
import type {RegionAvailability, RegionCode} from '@/core/domain/providers';
import type {AvailabilityState} from '@/features/title/public/useAvailability';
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
const AVAILABILITY: RegionAvailability = {region: 'IN', offers: {stream: [], free: [], ads: [], rent: [], buy: []}, link: null, attribution: 'JustWatch'};

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function regionStore(initial: RegionCode | null) {
  let resolved = initial;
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
    const url = new URL(String(input));
    if (url.pathname !== '/api/v2/availability') return Promise.resolve(new Response('{}', {status: 404}));
    const body: AvailabilityBody = JSON.parse(init!.body as string);
    bodies.push(body);
    const items = Object.fromEntries(body.keys.map((key) => [key, {...AVAILABILITY, region: body.region}]));
    return Promise.resolve(new Response(JSON.stringify({v: 2, region: body.region, items, failed: []}), {status: 200, headers: {'content-type': 'application/json'}}));
  };
  return bodies;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let round = 0; round < 6; round += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function mount(region: RegionStore, props: {key: TitleKey; region?: RegionCode}) {
  const kit = createKit();
  const {useAvailability} = kit.load<typeof import('@/features/title/public/useAvailability')>('src/features/title/public/useAvailability.ts', {'@/features/settings/public/region': region.module});
  const seen: AvailabilityState['status'][] = [];
  function Probe() {
    const state = useAvailability(props.key, props.region);
    seen.push(state.status);
    return React.createElement('Text', null, `${state.status}:${state.availability?.region ?? '-'}`);
  }
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = render(React.createElement(QueryClientProvider, {client}, React.createElement(Probe)));
  cleanups.push(() => {
    view.unmount();
    client.clear();
  });
  return {seen, text: () => view.root.findByType('Text').props.children};
}

test('Where to watch asks for nothing until the region is resolved, then asks once for that region', async () => {
  const bodies = recordAvailability();
  const region = regionStore(null);
  const probe = mount(region, {key: 'movie:603'});
  await settle();
  assert.deepEqual(bodies, []);
  assert.equal(probe.text(), 'loading:-');
  region.resolve('IN');
  await settle();
  assert.deepEqual(bodies, [{keys: ['movie:603'], region: 'IN'}]);
  assert.equal(probe.text(), 'ready:IN');
});

test('an explicit region and an already resolved region are asked for at once', async () => {
  const bodies = recordAvailability();
  const explicit = mount(regionStore(null), {key: 'movie:603', region: 'GB'});
  const resolved = mount(regionStore('DE'), {key: 'movie:604'});
  await settle();
  assert.deepEqual(bodies.map((body) => body.region).sort(), ['DE', 'GB']);
  assert.equal(explicit.text(), 'ready:GB');
  assert.equal(resolved.text(), 'ready:DE');
});
