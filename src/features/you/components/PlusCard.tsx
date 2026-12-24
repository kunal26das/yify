import {StyleSheet, View} from 'react-native';
import {Badge} from '@/core/ui/components/Badge';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {usePlus} from '@/features/monetization/public/plus';
import type {PlusEntitlement} from '@/features/monetization/public/types';
import {manageLink} from '../platform/plusSurface';
import {manageUrl, PLUS_CARD_BENEFITS, PLUS_CARD_COPY, PLUS_CARD_HREF, plusStatusLine} from '../plusCopy';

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
  const url = manageUrl(entitlement);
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
      {PLUS_CARD_BENEFITS.map((benefit) => (
        <View key={benefit} role="listitem" style={[styles.row, {gap: theme.space.sm}]}>
          <Icon name="check" size={18} color="primary"/>
          <Text variant="bodyMedium">{benefit}</Text>
        </View>
      ))}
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

  return (
    <View style={freeStyle}>
      <CardTitle/>
      <Benefits/>
      <View style={styles.start}>
        <Button variant="filled" label={PLUS_CARD_COPY.seePlus} href={PLUS_CARD_HREF}/>
      </View>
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
