import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {SIGN_IN_FAILED} from '../signInCopy';
import {dismissSignInError, getSession, signIn} from './session';

export {SIGN_IN_FAILED};

export async function signInWithFeedback(): Promise<boolean> {
  const signedIn = await signIn();
  if (!signedIn && getSession().error !== null) {
    showSnackbar({message: SIGN_IN_FAILED, tone: 'error'});
    dismissSignInError();
  }
  return signedIn;
}
