import {hasOwn} from '@/core/domain/objects';
import {DESKTOP_SIGN_IN_ERROR} from '@/core/platform/auth/desktopSignIn';
import {BROWSER_SIGN_IN_COPY, SIGN_IN_FAILED} from '../signInCopy';

export interface BrowserSignInFeedback {
  message: string;
  tone: 'neutral' | 'error';
  cancellable: boolean;
}

const FEEDBACK: Readonly<Record<string, BrowserSignInFeedback>> = {
  [DESKTOP_SIGN_IN_ERROR.busy]: {message: BROWSER_SIGN_IN_COPY.alreadyOpen, tone: 'neutral', cancellable: true},
  [DESKTOP_SIGN_IN_ERROR.cancelled]: {message: BROWSER_SIGN_IN_COPY.cancelled, tone: 'neutral', cancellable: false},
  [DESKTOP_SIGN_IN_ERROR.denied]: {message: BROWSER_SIGN_IN_COPY.denied, tone: 'neutral', cancellable: false},
  [DESKTOP_SIGN_IN_ERROR.timeout]: {message: BROWSER_SIGN_IN_COPY.timedOut, tone: 'error', cancellable: false},
  [DESKTOP_SIGN_IN_ERROR.browser]: {message: BROWSER_SIGN_IN_COPY.browserFailed, tone: 'error', cancellable: false},
};

const FAILED: BrowserSignInFeedback = {message: SIGN_IN_FAILED, tone: 'error', cancellable: false};

export function browserSignInFeedback(error: string | null): BrowserSignInFeedback | null {
  if (error === null) return null;
  return hasOwn(FEEDBACK, error) ? FEEDBACK[error] : FAILED;
}
