import {auth} from '@/core/platform/auth/firebaseAuth';

export function readIdToken(): Promise<string | null> {
  return auth.getIdToken(false);
}
