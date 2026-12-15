import {StyleSheet, View} from 'react-native';
import type {IconName} from '@/core/ui/icons/glyphs';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {IconButton} from '@/core/ui/components/IconButton';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';

export interface LibraryBannerProps {
  icon: IconName;
  message: string;
  action?: {label: string; onPress: () => void};
  onDismiss?: () => void;
  dismissLabel?: string;
}

export const DISMISS_LABEL = 'Dismiss';

export function LibraryBanner({icon, message, action, onDismiss, dismissLabel = DISMISS_LABEL}: LibraryBannerProps) {
  const theme = useTheme();
  return (
    <View
      role="status"
      style={[
        styles.row,
        {
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
          paddingRight: onDismiss ? theme.space.xs : theme.space.lg,
          paddingVertical: theme.space.sm,
          borderRadius: theme.shape.medium,
          backgroundColor: theme.colors.surfaceContainerLow,
        },
      ]}
    >
      <Icon name={icon} size={24} color="onSurfaceVariant"/>
      <View style={[styles.grow, {gap: theme.space.xs, paddingTop: theme.space.md}]}>
        <Text variant="bodyMedium">{message}</Text>
        {action ? (
          <View style={[styles.action, {marginLeft: -theme.space.md}]}>
            <Button label={action.label} variant="text" onPress={action.onPress}/>
          </View>
        ) : null}
      </View>
      {onDismiss ? <IconButton icon="close" label={dismissLabel} onPress={onDismiss}/> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  grow: {flex: 1, minWidth: 0},
  action: {alignItems: 'flex-start'},
});
