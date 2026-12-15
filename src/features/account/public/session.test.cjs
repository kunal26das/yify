const assert = require('node:assert/strict');
const {afterEach, test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');
const {spy} = require('../../../../tests/helpers/rnMock.cjs');
const {REDIRECT_FLAG, REDIRECT_REAUTH, STORED_SESSION, called, drain, firebaseUser, loadWebAuth, settled} = require('../../../core/platform/auth/testing/webAuth.cjs');

const SIGN_IN_FAILED = {message: "Couldn't sign in. Try again.", tone: 'error'};

function loadSession(options = {}) {
  const web = loadWebAuth(options);
  const showSnackbar = spy();
  const track = spy();
  const session = loadTs('src/features/account/public/session.ts', {
    '@/core/platform/auth/firebaseAuth': web.module,
    '@/core/platform/telemetry/events': {track, setUserProperties: spy()},
    '@/core/ui/components/SnackbarHost': {showSnackbar},
  });
  const feedback = loadTs('src/features/account/public/signInFeedback.ts', {
    './session': session,
    '@/core/ui/components/SnackbarHost': {showSnackbar},
  });
  const uids = [];
  session.subscribeUid((uid) => uids.push(uid));
  return {...web, session, feedback, showSnackbar, track, uids};
}

afterEach(() => {
  delete globalThis.window;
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
  assert.equal(session.getSession().account.uid, 'alice');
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
  assert.equal(reauth.session.getSession().account.uid, 'alice');
});

test('a stored session whose SDK fails to load can still be restored from the sign-in button', async () => {
  const {sdk, idle, session, feedback, showSnackbar, track, uids} = loadSession({localStorage: STORED_SESSION, currentUser: firebaseUser('alice'), sdkFailures: 1});
  session.startSession();
  assert.equal(session.getSession().ready, false);
  idle[0]();
  await drain();
  assert.deepEqual(session.getSession(), {ready: true, signingIn: false, available: true, account: null, error: null});
  assert.equal(await settled(feedback.signInWithFeedback()), true);
  assert.equal(session.getSession().account.uid, 'alice');
  assert.equal(called(sdk, 'signInWithPopup'), false);
  assert.deepEqual(uids, [null, 'alice']);
  assert.equal(track.calls.length, 0);
  assert.equal(session.isNewUser(), false);
  assert.equal(showSnackbar.calls.length, 0);
});
