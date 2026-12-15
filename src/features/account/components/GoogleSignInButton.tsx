import {Button} from '@/core/ui/components/Button';

export const GOOGLE_SIGN_IN_COPY = {
  label: 'Continue with Google',
  loading: 'Signing in…',
} as const;

export interface GoogleSignInButtonProps {
  loading: boolean;
  onPress: () => void;
}

export function GoogleSignInButton({loading, onPress}: GoogleSignInButtonProps) {
  return (
    <Button
      variant="outlined"
      label={loading ? GOOGLE_SIGN_IN_COPY.loading : GOOGLE_SIGN_IN_COPY.label}
      loading={loading}
      onPress={onPress}
    />
  );
}
