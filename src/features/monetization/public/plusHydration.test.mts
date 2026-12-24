import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ReactNode} from 'react';
import type {Accent as AccentName, Preferences, ThemePreference} from '@/core/domain/preferences';
import type {ThemeProviderProps} from '@/core/ui/theme/ThemeProvider.web';
import type {PlusEntitlement, PlusStatus} from '@/features/monetization/public/types';
import {React, createKit} from '../../../core/ui/testing/kit.mts';
import type {Kit} from '../../../core/ui/testing/kit.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';
import type {HydrationView} from '../../../../tests/helpers/hydration.mts';

type ThemePreferences = Pick<Preferences, 'theme' | 'accent'>;
type SessionState = 'loading' | 'signed-out';

const NOW = Date.parse('2026-12-22T10:00:00.000Z');
const MEMBER = 'uid-member';
const STORED_PREFERENCES: ThemePreferences = {theme: 'dark', accent: 'accent1'};
const SERVER_PREFERENCES: ThemePreferences = {theme: 'dark', accent: 'default'};
const PLUS_CACHE: PlusEntitlement = {
  active: true,
  productId: 'remove_ads_monthly_web',
  store: 'rc_billing',
  expiresAt: '2027-01-22T10:00:00.000Z',
  willRenew: true,
  billingIssue: false,
  managementUrl: null,
  status: 'plus',
  source: 'cache',
  appUserId: MEMBER,
  checkedAt: NOW - 60_000,
};

function refuse(): Promise<never> {
  return Promise.reject(new Error('a page view never reaches the purchases SDK'));
}

function selectTheme(preferences: ThemePreferences): ThemePreference {
  return preferences.theme;
}

function selectAccent(preferences: ThemePreferences): AccentName {
  return preferences.accent;
}

function webApp(kit: Kit, side: 'server' | 'client', options: {session: SessionState; hasKey: boolean}) {
  const {createPlusController} = kit.load<typeof import('@/features/monetization/plus/plusController')>('src/features/monetization/plus/plusController.ts');
  const {memoryStore} = kit.load<typeof import('@/features/monetization/testing/memoryStore')>('src/features/monetization/testing/memoryStore.ts');
  const storage = memoryStore(side === 'client' ? {'plus.entitlement.v1': JSON.stringify(PLUS_CACHE)} : {});
  const idle: (() => void)[] = [];
  const sdkCalls: string[] = [];
  let uidListener: (uid: string | null) => void = () => undefined;
  const controller = createPlusController({
    mode: 'web_checkout',
    adapter: {
      hasKey: options.hasKey,
      identify: (uid) => (sdkCalls.push(`identify:${uid}`) && refuse()) as Promise<never>,
      getCustomer: refuse,
      getOffers: () => Promise.resolve([]),
      purchase: refuse,
      restore: refuse,
    },
    storage,
    now: () => NOW,
    setTimer: () => 0,
    clearTimer: () => undefined,
    whenIdle: (callback) => idle.push(callback),
    subscribeUid: (listener) => {
      uidListener = listener;
      if (options.session === 'signed-out') listener(null);
      return () => undefined;
    },
    onAccountDeleted: () => () => undefined,
    subscribeReturn: () => () => undefined,
    isOnline: () => true,
    track: () => undefined,
    reportOperation: () => undefined,
    setPlusProperty: () => undefined,
    readV1Entitlement: () => null,
  });
  const plus = kit.load<typeof import('@/features/monetization/public/plus')>('src/features/monetization/public/plus.ts', {'../plus/plusRuntime': {plusController: () => controller}});
  const systemBars = kit.load<typeof import('@/core/ui/systemBars.web')>('src/core/ui/systemBars.web.ts');
  const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  const {ThemeProvider} = kit.load<{ThemeProvider: (props: Omit<ThemeProviderProps, 'children'>) => ReactNode}>('src/core/ui/theme/ThemeProvider.web.tsx', {'../systemBars': systemBars, './useTheme': themeModule});
  const {createStore, useStore} = kit.load<typeof import('@/core/store/createStore')>('src/core/store/createStore.ts');
  const preferences = createStore({load: () => STORED_PREFERENCES, serverState: SERVER_PREFERENCES});
  const statuses: PlusStatus[] = [];
  function Accent() {
    return React.createElement('p', {id: 'accent'}, themeModule.useTheme().accent);
  }
  function ThemedApp() {
    const preference = useStore(preferences, selectTheme);
    const stored = useStore(preferences, selectAccent);
    const {status} = plus.usePlus();
    statuses.push(status);
    return React.createElement(ThemeProvider, {preference, accent: plus.effectiveAccent({stored, status, fallback: 'default'})}, React.createElement(Accent));
  }
  function Root() {
    React.useEffect(() => {
      controller.start();
    }, []);
    return React.createElement(ThemedApp);
  }
  return {
    element: React.createElement(Root),
    controller,
    storage,
    statuses,
    sdkCalls,
    runIdle: () => {
      for (const callback of idle.splice(0)) callback();
    },
    signIn: (uid: string) => uidListener(uid),
  };
}

interface HydratedWebApp {
  view: HydrationView;
  app: ReturnType<typeof webApp> | null;
  accent: () => string | undefined;
}

async function hydrateWebApp({accent, session = 'loading', hasKey = true}: {accent: AccentName; session?: SessionState; hasKey?: boolean}): Promise<HydratedWebApp> {
  const kit = createKit({web: true});
  let client: ReturnType<typeof webApp> | null = null;
  const view = await assertHydrates({
    htmlAttributes: {'data-theme': 'dark', 'data-accent': accent},
    head: '<meta name="theme-color" content="#0B0D13"/>',
    render: (side) => {
      const app = webApp(kit, side, {session, hasKey});
      if (side === 'client') client = app;
      return app.element;
    },
  });
  return {view, app: client, accent: () => view.document.documentElement.dataset.accent};
}

test('a member\'s accent that the boot script painted survives hydration, the idle boot and the stored session loading', async () => {
  for (const hasKey of [true, false]) {
    const {view, app, accent} = await hydrateWebApp({accent: 'accent1', hasKey});
    try {
      assert.equal(view.serverHtml, '<p id="accent">default</p>');
      assert.equal(app!.statuses.at(-1), 'plus');
      assert.equal(view.html(), '<p id="accent">accent1</p>');
      assert.deepEqual(view.mutations(), []);
      await view.act(() => app!.runIdle());
      assert.equal(app!.controller.status(), 'plus');
      await view.act(() => app!.signIn(MEMBER));
      assert.equal(app!.controller.status(), 'plus');
      assert.deepEqual(view.mutations(), []);
      assert.equal(accent(), 'accent1');
      assert.deepEqual(app!.sdkCalls, []);
    } finally {
      view.unmount();
    }
  }
});

test('without a boot script the stored accent is written once, straight after hydration', async () => {
  const {view, app, accent} = await hydrateWebApp({accent: 'default'});
  try {
    assert.equal(app!.statuses.at(-1), 'plus');
    assert.deepEqual(view.mutations(), [{element: 'html', name: 'data-accent', value: 'accent1'}]);
    await view.act(() => app!.runIdle());
    await view.act(() => app!.signIn(MEMBER));
    assert.deepEqual(view.mutations(), [{element: 'html', name: 'data-accent', value: 'accent1'}]);
    assert.equal(accent(), 'accent1');
  } finally {
    view.unmount();
  }
});

test('a signed-out visitor\'s leftover cache is dropped before the first render after hydration and never colours the page', async () => {
  const {view, app, accent} = await hydrateWebApp({accent: 'default', session: 'signed-out'});
  try {
    assert.equal(app!.statuses.at(-1), 'free');
    assert.equal(app!.statuses.includes('plus'), false);
    assert.equal(app!.storage.data.has('plus.entitlement.v1'), false);
    await view.act(() => app!.runIdle());
    assert.deepEqual(view.mutations(), []);
    assert.equal(accent(), 'default');
  } finally {
    view.unmount();
  }
});
