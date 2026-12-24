import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Account, AuthSession} from '@/core/domain/account';
import type {SyncStatus} from '@/core/domain/sync/types';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import {React, act, createKit, render, spy, texts} from '../../../core/ui/testing/kit.mts';

type WithPendingCount<Status> = Status extends {pending: boolean} ? Omit<Status, 'pending'> & {pending: number} : never;
type CardStatus = SyncStatus | WithPendingCount<SyncStatus>;

interface CardOptions {
  session?: AuthSession;
  status?: CardStatus;
  signInResult?: boolean;
  errorAfter?: string | null;
  opensBrowser?: boolean;
}

const SIGNED_OUT: AuthSession = {ready: true, signingIn: false, available: true, account: null, error: null};
const ACCOUNT: Account = {uid: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', photoUrl: null};
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadCard({session = SIGNED_OUT, status = {state: 'signed-out'}, signInResult = false, errorAfter = null, opensBrowser = false}: CardOptions = {}) {
  const kit = createKit();
  const state = {session};
  const showSnackbar = spy();
  const syncNow = spy();
  const dismissSignInError = spy(() => {
    state.session = {...state.session, error: null};
  });
  const signIn = spy(async () => {
    state.session = {...state.session, error: errorAfter};
    return signInResult;
  });
  const mod = kit.load<typeof import('@/features/account/public/AccountCard')>('src/features/account/public/AccountCard.tsx', {
    './session': {useSession: () => state.session, getSession: () => state.session, signIn, dismissSignInError, signInOpensBrowser: () => opensBrowser},
    '@/features/sync/public/sync': {useSyncStatus: () => status, syncNow},
    '@/core/ui/components/SnackbarHost': {showSnackbar},
  });
  return {kit, mod, signIn, showSnackbar, syncNow, dismissSignInError};
}

test('the signed-out card offers Google sign-in and reports only real failures', async () => {
  const failing = loadCard({errorAfter: 'auth/network-request-failed'});
  const view = render(React.createElement(failing.mod.AccountCard));
  assert.ok(texts(view.root).includes('Sign in to sync'));
  assert.ok(texts(view.root).includes('Keep your watchlist, diary and lists in sync across your devices.'));
  await act(async () => {
    pressable(view.root, 'Continue with Google')!.props.onPress({});
  });
  assert.equal(failing.signIn.calls.length, 1);
  assert.deepEqual(failing.showSnackbar.calls, [[{message: "Couldn't sign in. Try again.", tone: 'error'}]]);
  assert.equal(failing.dismissSignInError.calls.length, 1);
  view.unmount();

  const cancelled = loadCard({errorAfter: null});
  const quiet = render(React.createElement(cancelled.mod.AccountCard));
  await act(async () => {
    pressable(quiet.root, 'Continue with Google')!.props.onPress({});
  });
  assert.equal(cancelled.signIn.calls.length, 1);
  assert.equal(cancelled.showSnackbar.calls.length, 0);
  quiet.unmount();
});

test('while signing in the button shows loading with Signing in…', () => {
  const {mod} = loadCard({session: {...SIGNED_OUT, signingIn: true}});
  const view = render(React.createElement(mod.AccountCard));
  const button = pressable(view.root, 'Signing in…');
  assert.ok(button);
  assert.equal(button.props.disabled, true);
  assert.equal(button.props['aria-busy'], true);
  view.unmount();
});

test('while the desktop browser sign-in is open the button stays pressable so a second click can say so', async () => {
  const {mod, signIn} = loadCard({session: {...SIGNED_OUT, signingIn: true}, opensBrowser: true});
  const view = render(React.createElement(mod.AccountCard));
  assert.equal(texts(view.root).includes('Signing in…'), false);
  const button = pressable(view.root, 'Continue with Google')!;
  assert.equal(button.props.disabled, false);
  await act(async () => {
    button.props.onPress({});
  });
  assert.equal(signIn.calls.length, 1);
  view.unmount();
});

test('the card waits for the session and hides when accounts are unavailable', () => {
  const pending = loadCard({session: {...SIGNED_OUT, ready: false}});
  const loading = render(React.createElement(pending.mod.AccountCard));
  assert.equal(loading.root.findAll((node) => node.type === 'View' && node.props['aria-busy'] === true).length, 1);
  assert.equal(texts(loading.root).includes('Sign in to sync'), false);
  loading.unmount();
  const off = loadCard({session: {...SIGNED_OUT, available: false}});
  const hidden = render(React.createElement(off.mod.AccountCard));
  assert.equal(hidden.root.findAll((node) => typeof node.type === 'string').length, 0);
  hidden.unmount();
});

test('the signed-in card links to account settings and shows the sync line', (t) => {
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: NOW});
  const {kit, mod} = loadCard({session: {...SIGNED_OUT, account: ACCOUNT}, status: {state: 'idle', lastSyncedAt: NOW - 30_000, pending: 0}});
  const view = render(React.createElement(mod.AccountCard));
  const link = view.byLabel('Account settings: Ada Lovelace')[0];
  assert.ok(link);
  assert.deepEqual(texts(link).filter(Boolean), ['AL', 'Ada Lovelace', 'ada@example.com', 'Synced just now']);
  act(() => link.props.onPress({}));
  assert.deepEqual(kit.router.push.calls, [['/settings/account']]);
  act(() => t.mock.timers.tick(2 * 60_000));
  assert.ok(texts(view.root).includes('Synced 2 minutes ago'));
  view.unmount();
});

test('a server sync error offers Try again outside the link', () => {
  const {mod, syncNow} = loadCard({
    session: {...SIGNED_OUT, account: ACCOUNT},
    status: {state: 'error', failure: 'server', sections: [], lastSyncedAt: NOW, pending: 2},
  });
  const view = render(React.createElement(mod.AccountCard));
  const link = view.byLabel('Account settings: Ada Lovelace')[0];
  assert.equal(texts(link).includes('Try again'), false);
  act(() => pressable(view.root, 'Try again')!.props.onPress({}));
  assert.equal(syncNow.calls.length, 1);
  view.unmount();
});

test('a denied sync asks to sign in again', async () => {
  const {mod, signIn} = loadCard({
    session: {...SIGNED_OUT, account: ACCOUNT},
    status: {state: 'error', failure: 'denied', sections: [], lastSyncedAt: NOW, pending: 0},
  });
  const view = render(React.createElement(mod.AccountCard));
  assert.ok(texts(view.root).includes('Sign in again to sync'));
  await act(async () => {
    pressable(view.root, 'Sign in')!.props.onPress({});
  });
  assert.equal(signIn.calls.length, 1);
  view.unmount();
});

test('the signed-in card renders the sync-owned status copy and its action for every state', (t) => {
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: NOW});
  const kit = createKit();
  const copy = kit.load<typeof import('@/features/sync/public/statusCopy')>('src/features/sync/public/statusCopy.ts');
  const statuses: SyncStatus[] = [
    {state: 'idle', lastSyncedAt: null, pending: false},
    {state: 'idle', lastSyncedAt: NOW - 3 * 3_600_000, pending: false},
    {state: 'idle', lastSyncedAt: NOW - 30 * 3_600_000, pending: false},
    {state: 'syncing', lastSyncedAt: NOW, pending: true},
    {state: 'error', failure: 'offline', sections: [], lastSyncedAt: NOW, pending: true},
    {state: 'error', failure: 'oversized', sections: ['lists'], lastSyncedAt: NOW, pending: true},
    {state: 'error', failure: 'newer-schema', sections: ['watchlist', 'recent'], lastSyncedAt: NOW, pending: false},
    {state: 'deleted'},
  ];
  for (const status of statuses) {
    const expected = copy.describeSyncStatus(status, NOW)!;
    assert.equal(expected.action, null);
    const {mod} = loadCard({session: {...SIGNED_OUT, account: ACCOUNT}, status});
    const view = render(React.createElement(mod.AccountCard));
    const link = view.byLabel('Account settings: Ada Lovelace')[0];
    assert.equal(texts(link).filter(Boolean).at(-1), expected.message);
    assert.equal(view.root.findAll((node) => node.type === 'Pressable' && node !== link).length, 0);
    view.unmount();
  }
  assert.equal(copy.describeSyncStatus(statuses[0], NOW)!.message, 'Syncing…');
  assert.equal(copy.describeSyncStatus(statuses[2], NOW)!.message, 'Synced 1 day ago');
  assert.equal(copy.describeSyncStatus(statuses[5], NOW)!.message, 'Your lists are too large to sync. Remove some items to continue.');
});
