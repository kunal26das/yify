import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import type {NetworkState} from 'expo-network';
import {createRnMock} from '../../../tests/helpers/rnMock.mts';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

type NetworkListener = (state: NetworkState) => void;

const require = createRequire(import.meta.url);
const {focusManager, onlineManager}: typeof import('@tanstack/react-query') = require('@tanstack/react-query');

function fakeNetwork(initial: NetworkState) {
  const listeners = new Set<NetworkListener>();
  let state = initial;
  return {
    addNetworkStateListener: (listener: NetworkListener) => {
      listeners.add(listener);
      return {remove: () => listeners.delete(listener)};
    },
    getNetworkStateAsync: async () => state,
    emit(next: NetworkState) {
      state = next;
      for (const listener of listeners) listener(next);
    },
  };
}

test('the native lifecycle feeds TanStack from one shared AppState subscription and the network listener', async () => {
  const rn = createRnMock();
  const network = fakeNetwork({isConnected: true, isInternetReachable: true});
  const {startQueryLifecycle} = loadTs<typeof import('@/core/query/lifecycle')>('src/core/query/lifecycle.ts', {'react-native': rn, 'expo-network': network});
  startQueryLifecycle();
  assert.equal(rn.AppState.addEventListener.calls.length, 1);
  rn.setAppState('background');
  assert.equal(focusManager.isFocused(), false);
  rn.setAppState('active');
  assert.equal(focusManager.isFocused(), true);
  network.emit({isConnected: true, isInternetReachable: false});
  assert.equal(onlineManager.isOnline(), false);
  network.emit({isConnected: true, isInternetReachable: true});
  assert.equal(onlineManager.isOnline(), true);
  startQueryLifecycle();
  assert.equal(rn.AppState.addEventListener.calls.length, 1);
  rn.setAppState('background');
  assert.equal(focusManager.isFocused(), false);
  rn.setAppState('active');
  focusManager.setEventListener(() => undefined);
  onlineManager.setEventListener(() => undefined);
});

test('the web lifecycle leaves the TanStack browser defaults alone', () => {
  const {startQueryLifecycle} = loadTs<typeof import('@/core/query/lifecycle.web')>('src/core/query/lifecycle.web.ts');
  assert.equal(startQueryLifecycle(), undefined);
});
