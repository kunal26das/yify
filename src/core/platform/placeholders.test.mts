import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {FirebaseOptions} from 'firebase/app';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

interface FakeApp {
  options: FirebaseOptions;
}

const scope = globalThis as {window?: {location: {host: string}}};

afterEach(() => {
  delete scope.window;
  delete process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN;
});

test('the web Firebase app uses the same-origin auth domain only on the proxied hosts', async () => {
  const web = loadTs<typeof import('@/core/platform/firebase/webApp.web')>('src/core/platform/firebase/webApp.web.ts');
  assert.equal(web.firebaseAuthDomain('yify.expo.app'), 'yify-2da67.firebaseapp.com');
  assert.equal(web.firebaseAuthDomain('YIFY--V2.expo.app'), 'yify--v2.expo.app');
  assert.equal(web.firebaseAuthDomain('localhost:8081'), 'yify-2da67.firebaseapp.com');
  process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'auth.example.com';
  assert.equal(web.firebaseAuthDomain('yify--abc123.expo.app'), 'auth.example.com');
  assert.equal(web.firebaseWebConfig('yify.expo.app').projectId, 'yify-2da67');
  assert.match(web.getFirebaseMeasurementId(), /^G-[A-Z0-9]+$/);
  assert.equal(await web.loadFirebaseApp(), null);
  const native = loadTs<typeof import('@/core/platform/firebase/webApp')>('src/core/platform/firebase/webApp.ts');
  assert.equal(await native.loadFirebaseApp(), null);
  assert.equal(native.getFirebaseMeasurementId(), null);
});

test('the web Firebase app is created once, lazily, with the host-derived config', async () => {
  const created: FakeApp[] = [];
  const firebaseApp = {getApps: () => created, initializeApp: (config: FirebaseOptions) => {
    const app = {options: config};
    created.push(app);
    return app;
  }};
  scope.window = {location: {host: 'yify--v2.expo.app'}};
  const web = loadTs<typeof import('@/core/platform/firebase/webApp.web')>('src/core/platform/firebase/webApp.web.ts', {'firebase/app': firebaseApp});
  const first = await web.loadFirebaseApp();
  const second = await web.loadFirebaseApp();
  assert.equal(first, second);
  assert.equal(created.length, 1);
  assert.equal(first!.options.authDomain, 'yify--v2.expo.app');
});
