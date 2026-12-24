import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ApiObservationStatus, ApiObserver} from '@/core/api/client';
import {createRnMock} from '../../../../tests/helpers/rnMock.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

test('startTelemetry registers the API observer once and applies consent to analytics', () => {
  const reports: unknown[][] = [];
  const applied: boolean[] = [];
  let observer = null as ApiObserver | null;
  const consent = loadTs<typeof import('@/core/platform/telemetry/consent')>('src/core/platform/telemetry/consent.ts');
  const start = loadTs<typeof import('@/core/platform/telemetry/start')>('src/core/platform/telemetry/start.ts', {
    'react-native': createRnMock(),
    'expo-network': {addNetworkStateListener: () => ({remove: () => undefined}), getNetworkStateAsync: async () => ({isConnected: true})},
    '@/core/api/client': {setApiObserver: (next: ApiObserver) => {
      observer = next;
    }},
    './analytics': {applyAnalyticsConsent: (value: boolean) => applied.push(value)},
    './consent': consent,
    './operations': {reportOperation: (...args: unknown[]) => reports.push(args)},
  });
  start.startTelemetry();
  start.startTelemetry();
  assert.deepEqual(applied, [false]);
  consent.applyTelemetryConsent(true);
  assert.deepEqual(applied, [false, true]);
  observer!({route: 'find', status: 404, ms: 12.4});
  observer!({route: 'home', status: 503, ms: 30});
  observer!({route: 'title', status: 'decode', ms: 5});
  assert.deepEqual(reports, [
    ['api.find', 'http_404', {attributes: {ms: 12}}],
    ['api.home', 'http_5xx', {attributes: {ms: 30}}],
    ['api.title', 'invalid_response', {attributes: {ms: 5}}],
  ]);
});

test('API outcomes map to the operation catalogue', () => {
  const start = loadTs<typeof import('@/core/platform/telemetry/start')>('src/core/platform/telemetry/start.ts', {
    'react-native': createRnMock(),
    'expo-network': {addNetworkStateListener: () => ({remove: () => undefined}), getNetworkStateAsync: async () => ({isConnected: true})},
    '@/core/api/client': {setApiObserver: () => undefined},
    './analytics': {applyAnalyticsConsent: () => undefined},
    './operations': {reportOperation: () => undefined},
  });
  const outcome = (status: ApiObservationStatus, online = true) => start.apiOutcome({route: 'home', status, ms: 1}, online);
  assert.deepEqual([200, 404, 429, 500, 504, 400, 413].map((status) => outcome(status)), ['ok', 'http_404', 'http_429', 'http_5xx', 'http_5xx', 'http_4xx', 'http_4xx']);
  assert.equal(outcome('network'), 'network');
  assert.equal(outcome('network', false), 'offline');
  assert.equal(outcome('timeout'), 'timeout');
  assert.equal(start.apiOperation('img'), 'api.img');
  assert.equal(start.apiOperation('Shows-Page'), 'api.shows_page');
});
