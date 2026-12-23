import {StyleSheet, View} from 'react-native';
import {Avatar} from '@/core/ui/components/Avatar';
import {Icon} from '@/core/ui/components/Icon';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useSyncStatus} from '@/features/sync/public/sync';
import {GoogleSignInButton} from '../components/GoogleSignInButton';
import {SyncActionButton, useSyncLine} from '../components/SyncStatusLine';
import {signInOpensBrowser, useSession} from './session';
import {signInWithFeedback} from './signInFeedback';

export const ACCOUNT_CARD_COPY = {
  title: 'Sign in to sync',
  body: 'Keep your watchlist, diary and lists in sync across your devices.',
  fallbackName: 'Your account',
  open: 'Account settings',
} as const;

export function accountDisplayName(account: {name: string | null; email: string | null}): string {
  return account.name?.trim() || account.email || ACCOUNT_CARD_COPY.fallbackName;
}

function useCardStyle() {
  const theme = useTheme();
  return [styles.card, {backgroundColor: theme.colors.surfaceContainerLow, borderRadius: theme.shape.medium, padding: theme.space.lg, gap: theme.space.md}];
}

function SignedInCard({account}: {account: {name: string | null; email: string | null; photoUrl: string | null}}) {
  const theme = useTheme();
  const cardStyle = useCardStyle();
  const line = useSyncLine(useSyncStatus());
  const name = accountDisplayName(account);
  return (
    <View style={cardStyle}>
      <Touchable
        href="/settings/account"
        aria-label={`${ACCOUNT_CARD_COPY.open}: ${name}`}
        shape="medium"
        style={[styles.row, {gap: theme.space.lg, margin: -theme.space.sm, padding: theme.space.sm}]}
      >
        <Avatar name={name} photoUrl={account.photoUrl} size={56} decorative/>
        <View style={styles.texts}>
          <Text variant="titleMedium" numberOfLines={1}>{name}</Text>
          {account.email ? <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={1}>{account.email}</Text> : null}
          {line ? <Text variant="bodySmall" color="onSurfaceVariant">{line.message}</Text> : null}
        </View>
        <Icon name="chevron_right" size={24} color="onSurfaceVariant"/>
      </Touchable>
      {line?.action ? <SyncActionButton action={line.action}/> : null}
    </View>
  );
}

export function AccountCard() {
  const theme = useTheme();
  const session = useSession();
  const cardStyle = useCardStyle();
  if (!session.ready) {
    return (
      <View style={[cardStyle, styles.row, {gap: theme.space.lg}]} aria-busy>
        <Skeleton shape="circle" width={56}/>
        <View style={styles.texts}>
          <Skeleton shape="text" width="60%" lines={2}/>
        </View>
      </View>
    );
  }
  if (session.account !== null) return <SignedInCard account={session.account}/>;
  if (!session.available) return null;
  return (
    <View style={cardStyle}>
      <View style={{gap: theme.space.xs}}>
        <Text variant="titleMedium">{ACCOUNT_CARD_COPY.title}</Text>
        <Text variant="bodyMedium" color="onSurfaceVariant">{ACCOUNT_CARD_COPY.body}</Text>
      </View>
      <GoogleSignInButton loading={session.signingIn && !signInOpensBrowser()} onPress={() => void signInWithFeedback()}/>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {alignSelf: 'stretch'},
  row: {flexDirection: 'row', alignItems: 'center'},
  texts: {flex: 1, minWidth: 0},
});
