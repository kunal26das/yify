import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {dismissSignInError, getSession, signIn} from './session';

export const SIGN_IN_FAILED = "Couldn't sign in. Try again.";

export async function signInWithFeedback(): Promise<boolean> {
  const signedIn = await signIn();
  if (!signedIn && getSession().error !== null) {
    showSnackbar({message: SIGN_IN_FAILED, tone: 'error'});
    dismissSignInError();
  }
  return signedIn;
}
