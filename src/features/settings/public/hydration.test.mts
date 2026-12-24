import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {afterEach, test} from 'node:test';
import React from 'react';
import type {QueryClient} from '@tanstack/react-query';
import type {Account, AuthSession} from '@/core/domain/account';
import type {Preferences} from '@/core/domain/preferences';
import type {Region} from '@/core/domain/providers';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';
import type {HydrationView} from '../../../../tests/helpers/hydration.mts';

type LiveModules = ReturnType<typeof webModules>;

const require = createRequire(import.meta.url);
const {QueryClientProvider, environmentManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

const h = React.createElement;
const originalFetch = globalThis.fetch;
const serverDefault = environmentManager.isServer();
const WINDOW = {useWindowDimensions: () => ({width: 1280, height: 900, scale: 1, fontScale: 1})};
const REGIONS: Region[] = [{code: 'GB', name: 'United Kingdom'}, {code: 'IN', name: 'India'}, {code: 'US', name: 'United States'}];
const ACCOUNT: Account = {uid: 'uid-ada', name: 'Ada QA', email: 'ada.qa@example.com', photoUrl: null};
const SERVER_LINE = 'US · 0 services · default · dark · no captions · unanswered · no analytics · signed out';
const STORED_LINE = 'India · 2 services · manual · light · captions · v3 · analytics · Ada QA';

afterEach(() => {
  globalThis.fetch = originalFetch;
  environmentManager.setIsServer(() => serverDefault);
});

function stored(savedAt: number) {
  return {
    'v2.prefs': {v: 1, d: {
      values: {theme: 'light', accent: 'default', region: 'IN', services: {IN: [8, 119]}, recentPaused: false, trailerCaptions: true},
      stamps: {theme: 5, accent: 0, region: 6, services: 7, recentPaused: 0, trailerCaptions: 8},
      rev: 4,
    }},
    'v2.consent': {v: 1, d: {analytics: true, youtube: false, noticeVersion: 'v3', decidedAt: '2026-12-01T10:00:00.000Z'}},
    'v2.region.detected': {v: 1, d: {code: 'GB', source: 'geo', at: savedAt}},
    'v2.cache.reference': {v: 1, d: {savedAt, genres: [], regions: REGIONS}},
  };
}

function signedIn(): AuthSession {
  return {ready: true, signingIn: false, available: true, account: ACCOUNT, error: null};
}

function webModules() {
  const quiet = () => undefined;
  const base = {
    '@/core/storage/kv': loadTs<typeof import('@/core/storage/kv.web')>('src/core/storage/kv.web.ts'),
    '@/core/platform/hydration': loadTs<typeof import('@/core/platform/hydration.web')>('src/core/platform/hydration.web.ts'),
    'react-native': WINDOW,
    '../settingChanges': {trackPreferenceChange: quiet, trackSettingChange: quiet},
  };
  const preferences = loadTs<typeof import('@/features/settings/public/preferences')>('src/features/settings/public/preferences.ts', base);
  const region = loadTs<typeof import('@/features/settings/public/region')>('src/features/settings/public/region.ts', {
    ...base,
    './preferences': preferences,
    '../platform/regionProbe': {regionProbe: {geo: null, device: () => 'US'}, initialDetection: () => null},
  });
  const streaming = loadTs<typeof import('@/features/settings/public/streaming')>('src/features/settings/public/streaming.ts', {...base, './preferences': preferences});
  const consent = loadTs<typeof import('@/features/settings/public/consent')>('src/features/settings/public/consent.ts', {
    ...base,
    '@/core/platform/appState': {isForeground: () => true, subscribeForeground: () => quiet},
    '@/core/platform/telemetry/consent': {applyTelemetryConsent: quiet},
  });
  const session = loadTs<typeof import('@/features/account/public/session')>('src/features/account/public/session.ts', {
    '@/core/platform/auth/firebaseAuth': {
      auth: {start: quiet, getSession: signedIn, subscribe: () => quiet, signIn: async () => true},
      subscribeSignIns: () => quiet,
    },
    '@/core/platform/telemetry/events': {setUserProperties: quiet, track: quiet},
    '@/core/ui/components/SnackbarHost': {showSnackbar: quiet},
  });
  const names = loadTs<typeof import('@/features/settings/regionNames')>('src/features/settings/regionNames.ts');
  const {createQueryClient} = loadTs<typeof import('@/core/query/client')>('src/core/query/client.ts');
  return {preferences, region, streaming, consent, session, names, client: createQueryClient()};
}

function selectTheme(values: Preferences): Preferences['theme'] {
  return values.theme;
}

function selectCaptions(values: Preferences): boolean {
  return values.trailerCaptions;
}

function app(live: LiveModules) {
  function Settings({id}: {id: string}) {
    const code = live.region.useEffectiveRegion();
    const source = live.region.useRegionSource();
    const {regions} = live.streaming.useRegions();
    const services = live.streaming.useMyServices(code);
    const theme = live.preferences.usePreferences(selectTheme);
    const captions = live.preferences.usePreferences(selectCaptions);
    const consent = live.consent.useConsent();
    const session = live.session.useSession();
    const line = [
      live.names.regionName(regions, code),
      live.names.servicesCount(services.length),
      source,
      theme,
      captions ? 'captions' : 'no captions',
      consent.noticeVersion || 'unanswered',
      consent.analytics ? 'analytics' : 'no analytics',
      session.account === null ? 'signed out' : session.account.name,
    ];
    return h('p', {id}, line.join(' · '));
  }
  const fallback = h('p', null, 'loading');
  return h(QueryClientProvider, {client: live.client}, h('main', null,
    h(Settings, {id: 'root'}),
    h(React.Suspense, {fallback}, h(Settings, {id: 'outer'}), h(React.Suspense, {fallback}, h(Settings, {id: 'inner'})))));
}

function recordFetches() {
  const requests: string[] = [];
  globalThis.fetch = (input) => {
    requests.push(String(input));
    return new Promise(() => undefined);
  };
  return requests;
}

test('web hydration renders the server values of stored preferences, region, services, consent and session in every pass, then the stored ones', async () => {
  const savedAt = Date.now() - 60_000;
  const requests = recordFetches();
  const clients: QueryClient[] = [];
  let view: HydrationView | null = null;
  try {
    view = await assertHydrates({
      storage: stored(savedAt),
      render: (side) => {
        environmentManager.setIsServer(() => side === 'server');
        const live = webModules();
        clients.push(live.client);
        return app(live);
      },
    });
    assert.equal((view.serverHtml.match(new RegExp(SERVER_LINE, 'g')) ?? []).length, 3);
    assert.equal(view.hydrationHtml, view.serverHtml);
    await view.settle();
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
    assert.equal((view.html().match(new RegExp(STORED_LINE, 'g')) ?? []).length, 3);
    assert.deepEqual(requests, []);
  } finally {
    view?.unmount();
    for (const client of clients) client.clear();
  }
});
