import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import type {AuthSession} from '@/core/domain/account';
import type {PlusEntitlement} from '@/features/monetization/public/types';
import {React, act, createKit, hosts, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';

type AccessStatus = 200 | 401 | 403 | 503;

interface AuthorizedInit {
  headers: Record<string, string>;
}

interface AccessRequest {
  url: string;
  authorization: string;
}

interface SetupOptions {
  session: AuthSession;
  entitlement?: PlusEntitlement;
  status?: AccessStatus;
  token?: string;
}

const require = createRequire(import.meta.url);
const {QueryClient, QueryClientProvider}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const originalFetch = globalThis.fetch;
const cleanups: (() => void)[] = [];
const SIGNED_OUT: AuthSession = {ready: true, signingIn: false, available: true, account: null, error: null};
const SIGNED_IN: AuthSession = {...SIGNED_OUT, account: {uid: 'uid-1', name: 'Ada', email: null, photoUrl: null}};
const FREE: PlusEntitlement = {active: false, productId: null, store: null, expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null, status: 'free', source: 'store', appUserId: 'uid-1', checkedAt: 1};
const SUBSCRIBED: PlusEntitlement = {...FREE, active: true, productId: 'prodanimemonthly', store: 'play_store', expiresAt: '2027-01-20T00:00:00.000Z', willRenew: true, status: 'plus'};

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  globalThis.fetch = originalFetch;
});

function setup({session, entitlement = FREE, status = 200, token = 'header.payload.signature'}: SetupOptions) {
  const kit = createKit();
  const requests: AccessRequest[] = [];
  globalThis.fetch = spy(async (input: RequestInfo | URL, init: AuthorizedInit) => {
    requests.push({url: String(input), authorization: init.headers.Authorization});
    if (status === 200) return Response.json({v: 2, allowed: true});
    const code = {401: 'unauthorized', 403: 'subscription_required', 503: 'verification_unavailable'}[status];
    return Response.json({error: {code, message: 'x'}}, {status, headers: status === 503 ? {'Retry-After': '0'} : {}});
  });
  const state = {session, entitlement};
  const mocks = {
    '@/features/account/public/session': {useSession: () => state.session},
    '@/features/monetization/public/plus': {usePlus: () => ({status: state.entitlement.status, entitlement: state.entitlement})},
    '../idToken': {readIdToken: async () => token},
  };
  const {AnimeEntry} = kit.load<typeof import('@/features/anime/public/AnimeEntry')>('src/features/anime/public/AnimeEntry.tsx', mocks);
  const {ANIME_HREF} = kit.load<typeof import('@/features/anime/public/animeLink')>('src/features/anime/public/animeLink.ts', mocks);
  const client = new QueryClient({defaultOptions: {queries: {retryDelay: 1}}});
  const element = () => React.createElement(QueryClientProvider, {client}, React.createElement(AnimeEntry));
  const mount = () => {
    const view = render(element());
    cleanups.push(() => {
      view.unmount();
      client.clear();
    });
    return view;
  };
  return {kit, mount, element, requests, state, ANIME_HREF};
}

async function settle() {
  await act(async () => {
    for (let round = 0; round < 8; round += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  });
}

function row(view: RenderResult, label: string): TestInstance | undefined {
  return hosts(view.root, 'Pressable').find((node) => texts(node).includes(label));
}

test('a signed-out visitor sees no Anime entry and the client asks nothing', async () => {
  const {mount, requests} = setup({session: SIGNED_OUT});
  const view = mount();
  await settle();
  assert.equal(texts(view.root).includes('Anime'), false);
  assert.deepEqual(requests, []);
});

test('no entry shows while the session is still loading', async () => {
  const {mount, requests} = setup({session: {...SIGNED_OUT, ready: false}});
  const view = mount();
  await settle();
  assert.equal(texts(view.root).includes('Anime'), false);
  assert.deepEqual(requests, []);
});

test('a signed-in account without a qualifying subscription sees no entry, and neither does a refused token', async () => {
  for (const status of [403, 401, 503] as const) {
    const {mount, requests} = setup({session: SIGNED_IN, status});
    const view = mount();
    await settle();
    assert.equal(texts(view.root).includes('Anime'), false, String(status));
    assert.deepEqual(requests.map(({url}) => url), Array<string>(status === 503 ? 2 : 1).fill('https://yify.expo.app/api/v2/anime/access'), String(status));
  }
});

test('a subscriber the server confirms sees the Anime entry, which opens /anime', async () => {
  const {kit, mount, requests, ANIME_HREF} = setup({session: SIGNED_IN, entitlement: SUBSCRIBED});
  const view = mount();
  await settle();
  assert.ok(texts(view.root).includes('Anime'));
  assert.equal(ANIME_HREF, '/anime');
  act(() => row(view, 'Anime')!.props.onPress({}));
  assert.deepEqual(kit.router.push.calls.at(-1), ['/anime']);
  assert.deepEqual(requests, [{url: 'https://yify.expo.app/api/v2/anime/access', authorization: 'Bearer header.payload.signature'}]);
});

test('a change of subscription asks the server again', async () => {
  const {mount, element, requests, state} = setup({session: SIGNED_IN, status: 403});
  const view = mount();
  await settle();
  assert.equal(texts(view.root).includes('Anime'), false);
  state.entitlement = SUBSCRIBED;
  globalThis.fetch = spy(async (input: RequestInfo | URL, init: AuthorizedInit) => {
    requests.push({url: String(input), authorization: init.headers.Authorization});
    return Response.json({v: 2, allowed: true});
  });
  view.update(element());
  await settle();
  assert.equal(requests.length, 2);
  assert.ok(texts(view.root).includes('Anime'));
});
