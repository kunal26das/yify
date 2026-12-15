import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Account} from '@/core/domain/account';
import {createAuthState} from '@/core/platform/auth/authState';
import type {SignInResult} from './session';
import {createSession} from './session';

const ALICE: Account = {uid: 'alice', name: 'Alice Example', email: 'alice@example.com', photoUrl: null};
const BOB: Account = {uid: 'bob', name: 'Bob Example', email: 'bob@example.com', photoUrl: null};

function setup() {
  const state = createAuthState();
  const interactive: SignInResult[] = [];
  const signedIn: boolean[] = [];
  let signInImpl: () => Promise<boolean> = async () => false;
  const session = createSession(
    {
      start: () => undefined,
      getSession: () => state.get(),
      subscribe: (listener) => state.subscribe(listener),
      signIn: () => signInImpl(),
      subscribeSignIns: (listener) => state.subscribeSignIns(listener),
    },
    {
      interactiveSignIn: (event) => interactive.push(event),
      signedInChanged: (value) => signedIn.push(value),
    },
  );
  return {
    state,
    session,
    interactive,
    signedIn,
    setSignIn(run: () => Promise<boolean>) {
      signInImpl = run;
    },
  };
}

test('subscribeUid stays silent until the restored session is known, then emits once', () => {
  const {state, session} = setup();
  const seen: (string | null)[] = [];
  session.start();
  session.subscribeUid((uid) => seen.push(uid));
  assert.deepEqual(seen, []);
  state.update({available: true});
  assert.deepEqual(seen, []);
  state.update({ready: true, account: ALICE});
  assert.deepEqual(seen, ['alice']);
  state.update({account: {...ALICE, name: 'Alice Renamed'}});
  assert.deepEqual(seen, ['alice']);
  state.update({account: null});
  assert.deepEqual(seen, ['alice', null]);
});

test('a signed-out restore emits null once and later subscribers get the current uid at once', () => {
  const {state, session, signedIn} = setup();
  session.start();
  state.update({ready: true, available: true});
  const early: (string | null)[] = [];
  const late: (string | null)[] = [];
  session.subscribeUid((uid) => early.push(uid));
  assert.deepEqual(early, [null]);
  state.update({ready: true});
  assert.deepEqual(early, [null]);
  state.update({account: BOB});
  session.subscribeUid((uid) => late.push(uid));
  assert.deepEqual(early, [null, 'bob']);
  assert.deepEqual(late, ['bob']);
  assert.deepEqual(signedIn, [false, true]);
});

test('an interactive sign-in emits the uid only when it finishes, and isNewUser follows the account', async () => {
  const {state, session, interactive, setSignIn} = setup();
  session.start();
  state.update({ready: true, available: true});
  const seen: (string | null)[] = [];
  const checks: boolean[] = [];
  session.subscribeUid((uid) => {
    seen.push(uid);
    checks.push(session.isNewUser());
  });
  setSignIn(async () => {
    state.update({signingIn: true});
    state.update({account: ALICE});
    assert.deepEqual(seen, [null]);
    state.emitSignIn({uid: 'alice', newUser: true});
    state.update({signingIn: false});
    return true;
  });
  assert.equal(await session.signIn(), true);
  assert.deepEqual(seen, [null, 'alice']);
  assert.deepEqual(checks, [false, true]);
  assert.deepEqual(interactive, [{uid: 'alice', newUser: true}]);
  assert.equal(session.isNewUser(), true);
  state.update({account: null});
  assert.equal(session.isNewUser(), false);
  assert.deepEqual(seen, [null, 'alice', null]);
});

test('a restored session is never reported as an interactive sign-in or a new user', () => {
  const {state, session, interactive} = setup();
  session.start();
  state.update({ready: true, available: true, account: BOB});
  assert.equal(session.isNewUser(), false);
  assert.deepEqual(interactive, []);
});

test('signing in to an existing account is a login without a new user', async () => {
  const {state, session, interactive, setSignIn} = setup();
  session.start();
  state.update({ready: true, available: true});
  setSignIn(async () => {
    state.update({signingIn: true});
    state.emitSignIn({uid: 'bob', newUser: false});
    state.update({account: BOB, signingIn: false});
    return true;
  });
  await session.signIn();
  assert.deepEqual(interactive, [{uid: 'bob', newUser: false}]);
  assert.equal(session.isNewUser(), false);
});

test('the session store mirrors the adapter and a dismissed error stays hidden until a new one', () => {
  const {state, session} = setup();
  session.start();
  state.update({ready: true, available: true, error: 'auth/network-request-failed'});
  assert.equal(session.getSession().error, 'auth/network-request-failed');
  session.dismissError();
  assert.equal(session.getSession().error, null);
  state.update({signingIn: true});
  assert.equal(session.getSession().error, null);
  state.update({signingIn: false, error: null});
  state.update({error: 'auth/internal-error'});
  assert.equal(session.getSession().error, 'auth/internal-error');
});

test('start is idempotent and a throwing uid listener does not stop the others', () => {
  const {state, session} = setup();
  session.start();
  session.start();
  const seen: (string | null)[] = [];
  session.subscribeUid(() => {
    throw new Error('listener failed');
  });
  session.subscribeUid((uid) => seen.push(uid));
  state.update({ready: true, account: ALICE});
  assert.deepEqual(seen, ['alice']);
});
