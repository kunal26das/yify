import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {DesktopSignInResult} from '@/core/platform/desktop';
import type {SnackbarRequest} from '@/core/ui/components/SnackbarHost';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';
import {spy} from '../../../../tests/helpers/rnMock.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {REDIRECT_FLAG, REDIRECT_REAUTH, STORED_SESSION, called, desktopBridge, drain, firebaseUser, loadWebAuth, settled} from '../../../core/platform/auth/testing/webAuth.mts';
import type {WebAuthOptions} from '../../../core/platform/auth/testing/webAuth.mts';

type ShownSnackbar = Omit<SnackbarRequest, 'action'> & {action?: string};

interface BrowserFlow {
  finish: ((result: DesktopSignInResult) => void) | null;
  start?: () => Promise<DesktopSignInResult>;
}

const scope = globalThis as {window?: unknown; yifyDesktop?: unknown};

const SIGN_IN_FAILED: SnackbarRequest = {message: "Couldn't sign in. Try again.", tone: 'error'};
const ID_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJhdWQiOiJkZXNrdG9wIn0.c2lnbmF0dXJl';
const WAITING = 'Continue in your browser to sign in.';
const ALREADY_OPEN = 'Sign-in is already open in your browser.';
const SNACKBAR_KEY = 'account.browser-sign-in';

function loadSession(options: WebAuthOptions = {}) {
  const web = loadWebAuth(options);
  const showSnackbar = spy();
  const dismissSnackbar = spy();
  const track = spy();
  const session = loadTs<typeof import('@/features/account/public/session')>('src/features/account/public/session.ts', {
    '@/core/platform/auth/firebaseAuth': web.module,
    '@/core/platform/telemetry/events': {track, setUserProperties: spy()},
    '@/core/ui/components/SnackbarHost': {showSnackbar, dismissSnackbar},
  });
  const feedback = loadTs<typeof import('@/features/account/public/signInFeedback')>('src/features/account/public/signInFeedback.ts', {
    './session': session,
    '@/core/ui/components/SnackbarHost': {showSnackbar, dismissSnackbar},
  });
  const uids: (string | null)[] = [];
  session.subscribeUid((uid) => uids.push(uid));
  return {...web, session, feedback, showSnackbar, dismissSnackbar, track, uids};
}

function pendingBrowser() {
  const flow: BrowserFlow = {finish: null};
  flow.start = () => new Promise((resolve) => {
    flow.finish = resolve;
  });
  return flow;
}

function snackbars(showSnackbar: Spy): ShownSnackbar[] {
  return showSnackbar.calls.map(([request]) => ({...request, ...(request.action ? {action: request.action.label} : {})}));
}

afterEach(() => {
  delete scope.window;
  delete scope.yifyDesktop;
});

test('a redirect sign-in that fails on the way back shows the sign-in snackbar once', async () => {
  const {session, showSnackbar, uids} = loadSession({sessionStorage: {[REDIRECT_FLAG]: '1'}, redirectResultError: 'auth/network-request-failed'});
  session.startSession();
  await drain();
  assert.deepEqual(showSnackbar.calls, [[SIGN_IN_FAILED]]);
  assert.deepEqual(session.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.deepEqual(uids, [null]);
});

test('a redirect return that cannot load the SDK shows the snackbar once and the button can try again', async () => {
  const {sdk, session, feedback, showSnackbar} = loadSession({sessionStorage: {[REDIRECT_FLAG]: '1'}, sdkFailures: 1});
  session.startSession();
  await drain();
  assert.deepEqual(showSnackbar.calls, [[SIGN_IN_FAILED]]);
  assert.equal(session.getSession().available, true);
  assert.equal(await settled(feedback.signInWithFeedback()), true);
  assert.equal(called(sdk, 'signInWithPopup'), true);
  assert.equal(session.getSession().account!.uid, 'alice');
  assert.equal(showSnackbar.calls.length, 1);
});

test('a failed tap shows the snackbar once, not again from the session', async () => {
  const {session, feedback, showSnackbar} = loadSession({popupError: 'auth/network-request-failed'});
  session.startSession();
  assert.equal(await settled(feedback.signInWithFeedback()), false);
  await drain();
  assert.deepEqual(showSnackbar.calls, [[SIGN_IN_FAILED]]);
  assert.equal(session.getSession().error, null);
  assert.equal(session.getSession().available, true);
});

test('a cancelled popup and a failed reauthentication redirect stay silent', async () => {
  const cancelled = loadSession({popupError: 'auth/popup-closed-by-user'});
  cancelled.session.startSession();
  assert.equal(await settled(cancelled.feedback.signInWithFeedback()), false);
  await drain();
  assert.equal(cancelled.showSnackbar.calls.length, 0);
  const reauth = loadSession({
    currentUser: firebaseUser('alice'),
    localStorage: STORED_SESSION,
    sessionStorage: {[REDIRECT_FLAG]: '1', [REDIRECT_REAUTH]: '1'},
    redirectResultError: 'auth/network-request-failed',
  });
  reauth.session.startSession();
  await drain();
  assert.equal(reauth.showSnackbar.calls.length, 0);
  assert.equal(reauth.session.getSession().account!.uid, 'alice');
});

test('a stored session whose SDK fails to load can still be restored from the sign-in button', async () => {
  const {sdk, idle, session, feedback, showSnackbar, track, uids} = loadSession({localStorage: STORED_SESSION, currentUser: firebaseUser('alice'), sdkFailures: 1});
  session.startSession();
  assert.equal(session.getSession().ready, false);
  idle[0]();
  await drain();
  assert.deepEqual(session.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.equal(await settled(feedback.signInWithFeedback()), true);
  assert.equal(session.getSession().account!.uid, 'alice');
  assert.equal(called(sdk, 'signInWithPopup'), false);
  assert.deepEqual(uids, [null, 'alice']);
  assert.equal(track.calls.length, 0);
  assert.equal(session.isNewUser(), false);
  assert.equal(showSnackbar.calls.length, 0);
});

test('the web keeps its popup sign-in and never shows the browser snackbar', async () => {
  const {session, feedback, showSnackbar, dismissSnackbar} = loadSession();
  session.startSession();
  assert.equal(session.signInOpensBrowser(), false);
  assert.equal(await settled(feedback.signInWithFeedback()), true);
  assert.equal(showSnackbar.calls.length, 0);
  assert.equal(dismissSnackbar.calls.length, 0);
});

test('on desktop sign-in waits for the browser with a cancel action and signs in quietly when it returns', async () => {
  const browser = pendingBrowser();
  const desktop = desktopBridge([browser.start]);
  const {sdk, session, feedback, showSnackbar, dismissSnackbar, track, uids} = loadSession({desktop: desktop.bridge});
  session.startSession();
  assert.equal(session.signInOpensBrowser(), true);
  const pending = feedback.signInWithFeedback();
  await drain();
  assert.deepEqual(snackbars(showSnackbar), [{message: WAITING, action: 'Cancel', duration: 'indefinite', key: SNACKBAR_KEY}]);
  assert.equal(session.getSession().signingIn, true);
  browser.finish!({status: 'ok', idToken: ID_TOKEN});
  assert.equal(await pending, true);
  assert.deepEqual(dismissSnackbar.calls, [[SNACKBAR_KEY]]);
  assert.equal(showSnackbar.calls.length, 1);
  assert.equal(called(sdk, 'signInWithCredential'), true);
  assert.equal(session.getSession().account!.uid, 'alice');
  assert.deepEqual(uids, [null, 'alice']);
  assert.deepEqual(track.calls.map(([event]) => event.name), ['login']);
});

test('cancelling from the snackbar closes the browser flow and says so once', async () => {
  const browser = pendingBrowser();
  const desktop = desktopBridge([browser.start]);
  const {session, feedback, showSnackbar} = loadSession({desktop: desktop.bridge});
  session.startSession();
  const pending = feedback.signInWithFeedback();
  await drain();
  showSnackbar.calls[0][0].action.onPress();
  assert.deepEqual(desktop.calls, [['signInWithGoogle', 0], ['cancelGoogleSignIn', 0]]);
  browser.finish!({status: 'cancelled'});
  assert.equal(await pending, false);
  await drain();
  assert.deepEqual(snackbars(showSnackbar).slice(1), [{message: 'Sign-in cancelled.', tone: 'neutral'}]);
  assert.deepEqual(session.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
});

test('a refused consent, a timeout, a browser that cannot open and a failed exchange each leave one clear message', async () => {
  const cases: [DesktopSignInResult, ShownSnackbar | SnackbarRequest][] = [
    [{status: 'denied'}, {message: 'Sign-in was cancelled in your browser.', tone: 'neutral'}],
    [{status: 'timeout'}, {message: 'Sign-in timed out. Try again.', tone: 'error'}],
    [{status: 'browser'}, {message: "Couldn't open your browser. Try again.", tone: 'error'}],
    [{status: 'failed', reason: 'token'}, SIGN_IN_FAILED],
    [{status: 'failed', reason: 'port'}, SIGN_IN_FAILED],
    [{status: 'busy'}, {message: ALREADY_OPEN, tone: 'neutral', action: 'Cancel'}],
  ];
  for (const [result, expected] of cases) {
    const desktop = desktopBridge([result]);
    const {session, feedback, showSnackbar} = loadSession({desktop: desktop.bridge});
    session.startSession();
    assert.equal(await settled(feedback.signInWithFeedback()), false, result.status);
    await drain();
    assert.deepEqual(snackbars(showSnackbar), [{message: WAITING, action: 'Cancel', duration: 'indefinite', key: SNACKBAR_KEY}, expected], result.status);
    assert.deepEqual(session.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null}, result.status);
  }
});

test('a second click while the browser is open says so with a cancel action and opens nothing new', async () => {
  const browser = pendingBrowser();
  const desktop = desktopBridge([browser.start]);
  const {session, feedback, showSnackbar} = loadSession({desktop: desktop.bridge});
  session.startSession();
  const first = feedback.signInWithFeedback();
  await drain();
  assert.equal(await settled(feedback.signInWithFeedback()), false);
  assert.equal(await settled(session.signIn()), false);
  assert.deepEqual(snackbars(showSnackbar), [
    {message: WAITING, action: 'Cancel', duration: 'indefinite', key: SNACKBAR_KEY},
    {message: ALREADY_OPEN, action: 'Cancel', duration: 'indefinite', key: SNACKBAR_KEY},
    {message: ALREADY_OPEN, action: 'Cancel', duration: 'indefinite', key: SNACKBAR_KEY},
  ]);
  showSnackbar.calls[2][0].action.onPress();
  browser.finish!({status: 'cancelled'});
  assert.equal(await first, false);
  assert.deepEqual(desktop.calls, [['signInWithGoogle', 0], ['cancelGoogleSignIn', 0]]);
  const retry = desktopBridge([{status: 'ok', idToken: ID_TOKEN}]);
  scope.yifyDesktop = retry.bridge;
  assert.equal(await settled(feedback.signInWithFeedback()), true, 'the next click starts a fresh sign-in');
  assert.equal(session.getSession().account!.uid, 'alice');
});

test('a token Firebase refuses after the browser returns shows the usual failure once', async () => {
  const desktop = desktopBridge([{status: 'ok', idToken: ID_TOKEN}]);
  const {session, feedback, showSnackbar} = loadSession({desktop: desktop.bridge, credentialError: 'auth/invalid-credential'});
  session.startSession();
  assert.equal(await settled(feedback.signInWithFeedback()), false);
  await drain();
  assert.deepEqual(snackbars(showSnackbar).slice(1), [SIGN_IN_FAILED]);
  assert.equal(session.getSession().error, null);
});
