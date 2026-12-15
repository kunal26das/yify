import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {APP_NAME} from '@/core/config/app';
import {track} from '@/core/platform/telemetry/events';
import {Badge} from '@/core/ui/components/Badge';
import {Button} from '@/core/ui/components/Button';
import {GetItOnGooglePlay} from '@/core/ui/components/GetItOnGooglePlay';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useSession} from '@/features/account/public/session';
import {signInWithFeedback} from '@/features/account/public/signInFeedback';
import {usePlus} from '@/features/monetization/public/plus';
import type {PlusEntitlement} from '@/features/monetization/public/types';
import {manageLink, PLUS_SURFACE, WEB_CHECKOUT} from '../platform/plusSurface';
import {manageUrl, PLUS_CARD_COPY, PLUS_CARD_HREF, plusBenefits, plusStatusLine} from '../plusCopy';

export const PLAY_CTA = `Get ${APP_NAME} Plus on Google Play`;

function useCardStyle(container: 'surfaceContainerLow' | 'errorContainer') {
  const theme = useTheme();
  return [styles.card, {backgroundColor: theme.colors[container], borderRadius: theme.shape.medium, padding: theme.space.lg, gap: theme.space.md}];
}

function CardTitle() {
  const theme = useTheme();
  return (
    <View style={[styles.row, {gap: theme.space.sm}]}>
      <Text variant="titleMedium">{PLUS_CARD_COPY.title}</Text>
      <Badge size="large" tone="plus"/>
    </View>
  );
}

function ManageButton({entitlement, variant}: {entitlement: PlusEntitlement; variant: 'tonal' | 'outlined'}) {
  const url = manageUrl(entitlement, PLUS_SURFACE);
  if (url === null) return null;
  return (
    <View style={styles.start}>
      <Button variant={variant} label={PLUS_CARD_COPY.manage} trailingIcon="open_in_new" {...manageLink(url)}/>
    </View>
  );
}

function Benefits() {
  const theme = useTheme();
  return (
    <View role="list" style={{gap: theme.space.xs}}>
      {plusBenefits(PLUS_SURFACE).map((benefit) => (
        <View key={benefit} role="listitem" style={[styles.row, {gap: theme.space.sm}]}>
          <Icon name="check" size={18} color="primary"/>
          <Text variant="bodyMedium">{benefit}</Text>
        </View>
      ))}
    </View>
  );
}

function PlayLinkActions() {
  const theme = useTheme();
  const session = useSession();
  const plus = usePlus();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await plus.ensureKnown();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <View style={{gap: theme.space.sm}}>
      <Text variant="bodyMedium" color="onSurfaceVariant">{PLAY_CTA}</Text>
      <GetItOnGooglePlay onPress={() => track({name: 'play_store_open', params: {placement: 'you_card'}})}/>
      <View style={[styles.start, {marginLeft: -theme.space.md}]}>
        {session.account === null ? (
          session.available ? <Button variant="text" label={PLUS_CARD_COPY.signIn} loading={session.signingIn} onPress={() => void signInWithFeedback()}/> : null
        ) : (
          <Button variant="text" label={PLUS_CARD_COPY.refresh} loading={refreshing} onPress={() => void refresh()}/>
        )}
      </View>
    </View>
  );
}

export function PlusCard() {
  const theme = useTheme();
  const plus = usePlus();
  const freeStyle = useCardStyle('surfaceContainerLow');
  const billingStyle = useCardStyle('errorContainer');
  const {entitlement} = plus;

  if (plus.status === 'plus' && entitlement.billingIssue) {
    return (
      <View style={billingStyle} role="alert">
        <View style={[styles.top, {gap: theme.space.sm}]}>
          <Icon name="error" size={24} color="onErrorContainer"/>
          <Text variant="bodyMedium" color="onErrorContainer" style={styles.grow}>{PLUS_CARD_COPY.billing}</Text>
        </View>
        <ManageButton entitlement={entitlement} variant="outlined"/>
      </View>
    );
  }

  if (plus.status === 'plus') {
    return (
      <View style={freeStyle}>
        <CardTitle/>
        <Text variant="bodyMedium">{plusStatusLine(entitlement)}</Text>
        <ManageButton entitlement={entitlement} variant="tonal"/>
      </View>
    );
  }

  const playLink = PLUS_SURFACE === 'web' && !WEB_CHECKOUT;
  return (
    <View style={freeStyle}>
      <CardTitle/>
      <Benefits/>
      {playLink ? (
        <PlayLinkActions/>
      ) : (
        <View style={styles.start}>
          <Button variant="filled" label={PLUS_CARD_COPY.seePlus} href={PLUS_CARD_HREF}/>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {alignSelf: 'stretch'},
  row: {flexDirection: 'row', alignItems: 'center'},
  top: {flexDirection: 'row', alignItems: 'flex-start'},
  grow: {flex: 1},
  start: {alignItems: 'flex-start'},
});
