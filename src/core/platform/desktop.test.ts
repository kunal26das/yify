import assert from 'node:assert/strict';
import {test} from 'node:test';
import {desktopApiOrigin, desktopGoogleSignIn, desktopSignInResult, isDesktopApp} from './desktop';

test('browsers without the desktop bridge keep same-origin API calls', () => {
  assert.equal(desktopApiOrigin(undefined), '');
  assert.equal(desktopApiOrigin(null), '');
  assert.equal(desktopApiOrigin({isDesktop: true}), '');
  assert.equal(desktopApiOrigin('https://yify.expo.app'), '');
});

test('the desktop bridge supplies an https origin or a loopback test server', () => {
  assert.equal(desktopApiOrigin({apiOrigin: 'https://yify.expo.app'}), 'https://yify.expo.app');
  assert.equal(desktopApiOrigin({apiOrigin: 'https://yify--v2.expo.app/api/v2/'}), 'https://yify--v2.expo.app');
  assert.equal(desktopApiOrigin({apiOrigin: 'http://127.0.0.1:18790'}), 'http://127.0.0.1:18790');
  assert.equal(desktopApiOrigin({apiOrigin: 'http://localhost:8081'}), 'http://localhost:8081');
});

test('unsafe or malformed desktop origins fall back to same-origin calls', () => {
  for (const apiOrigin of ['http://yify.expo.app', 'http://10.0.0.2:8081', 'javascript:alert(1)', 'file:///etc', 'https://u:p@yify.expo.app', 'nope', '', 42]) {
    assert.equal(desktopApiOrigin({apiOrigin}), '', String(apiOrigin));
  }
});

test('only the bridge the desktop preload installs marks the desktop app', () => {
  assert.equal(isDesktopApp({isDesktop: true, platform: 'darwin', apiOrigin: 'https://yify.expo.app'}), true);
  for (const bridge of [undefined, null, {}, {isDesktop: 'true'}, {isDesktop: 1}, 'desktop', true]) {
    assert.equal(isDesktopApp(bridge), false, String(bridge));
  }
  const global = globalThis as {yifyDesktop?: unknown};
  assert.equal(isDesktopApp(), false);
  global.yifyDesktop = {isDesktop: true};
  try {
    assert.equal(isDesktopApp(), true);
  } finally {
    delete global.yifyDesktop;
  }
});

const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

function bridgeWith(start: () => unknown, calls: string[] = []) {
  return {
    isDesktop: true,
    signInWithGoogle: (...args: unknown[]) => {
      calls.push(`start:${args.length}`);
      return start();
    },
    cancelGoogleSignIn: (...args: unknown[]) => {
      calls.push(`cancel:${args.length}`);
    },
  };
}

test('Google sign-in is offered only when the desktop preload exposes it', () => {
  const noop = () => undefined;
  for (const bridge of [undefined, null, {}, {isDesktop: true}, {isDesktop: true, signInWithGoogle: noop}, {isDesktop: true, cancelGoogleSignIn: noop},
    {isDesktop: true, signInWithGoogle: 'yes', cancelGoogleSignIn: noop}, {signInWithGoogle: noop, cancelGoogleSignIn: noop}]) {
    assert.equal(desktopGoogleSignIn(bridge), null, JSON.stringify(bridge));
  }
  assert.notEqual(desktopGoogleSignIn(bridgeWith(noop)), null);
  const global = globalThis as {yifyDesktop?: unknown};
  assert.equal(desktopGoogleSignIn(), null);
  global.yifyDesktop = bridgeWith(noop);
  try {
    assert.notEqual(desktopGoogleSignIn(), null);
  } finally {
    delete global.yifyDesktop;
  }
});

test('the renderer accepts only a well-formed ID token or a known outcome from the main process', () => {
  assert.deepEqual(desktopSignInResult({status: 'ok', idToken: TOKEN, accessToken: 'fake-access-token', refreshToken: 'fake-refresh-token'}), {status: 'ok', idToken: TOKEN});
  for (const status of ['busy', 'cancelled', 'denied', 'timeout', 'browser', 'failed', 'unavailable'] as const) {
    assert.deepEqual(desktopSignInResult({status}), {status});
  }
  assert.deepEqual(desktopSignInResult({status: 'failed', reason: 'token'}), {status: 'failed', reason: 'token'});
  assert.deepEqual(desktopSignInResult({status: 'failed', reason: 'stack trace here'}), {status: 'failed'});
  for (const value of [undefined, null, 'ok', 42, {}, {status: 'ok'}, {status: 'ok', idToken: 'not-a-jwt'}, {status: 'ok', idToken: `${TOKEN}.extra`},
    {status: 'ok', idToken: `a.${'b'.repeat(17000)}.c`}, {status: 'ok', idToken: 42}, {status: 'weird'}]) {
    assert.deepEqual(desktopSignInResult(value), {status: 'failed'}, JSON.stringify(value)?.slice(0, 40));
  }
});

test('the bridge sends no arguments, and a throwing or rejecting bridge ends as a failed sign-in', async () => {
  const calls: string[] = [];
  const working = desktopGoogleSignIn(bridgeWith(async () => ({status: 'ok', idToken: TOKEN}), calls));
  assert.deepEqual(await working?.signIn(), {status: 'ok', idToken: TOKEN});
  working?.cancel();
  assert.deepEqual(calls, ['start:0', 'cancel:0']);
  const rejecting = desktopGoogleSignIn(bridgeWith(() => Promise.reject(new Error('No handler registered'))));
  assert.deepEqual(await rejecting?.signIn(), {status: 'failed'});
  const throwing = desktopGoogleSignIn(bridgeWith(() => {
    throw new Error('Object has been destroyed');
  }));
  assert.deepEqual(await throwing?.signIn(), {status: 'failed'});
  const brokenCancel = desktopGoogleSignIn({
    isDesktop: true,
    signInWithGoogle: async () => ({status: 'cancelled'}),
    cancelGoogleSignIn: () => {
      throw new Error('gone');
    },
  });
  assert.doesNotThrow(() => brokenCancel?.cancel());
});
