import {auth} from '@/core/platform/auth/firebaseAuth';
import {prepareSignOut} from '@/features/sync/public/sync';
import {createSignOut} from '../auth/signOut';
import {getSession} from './session';

const run = createSignOut({
  currentUid: () => getSession().account?.uid ?? null,
  prepareSignOut,
  signOut: () => auth.signOut(),
});

export function signOut(): Promise<void> {
  return run();
}
