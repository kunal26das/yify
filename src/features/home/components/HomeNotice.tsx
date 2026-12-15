import {StyleSheet, View} from 'react-native';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HOME_COPY, homeNoticeMessage} from '../copy';
import type {HomeNotice as Notice} from '../hooks/useHome';
import {useSectionGutter} from '../hooks/useSectionGutter';

export interface HomeNoticeProps {
  notice: Notice | null;
  now: number;
  onRetry: () => void;
}

export function HomeNotice({notice, now, onRetry}: HomeNoticeProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  return (
    <View role="status" aria-live="polite" style={gutter}>
      {notice === null ? null : (
        <View
          style={[
            styles.banner,
            {
              gap: theme.space.md,
              minHeight: theme.layout.minTouchTarget,
              marginBottom: theme.space.lg,
              paddingLeft: theme.space.lg,
              paddingRight: theme.space.sm,
              paddingVertical: theme.space.xs,
              borderRadius: theme.shape.medium,
              backgroundColor: theme.colors.surfaceContainerHigh,
            },
          ]}
        >
          <Icon name="cloud_off" size={20} color="onSurfaceVariant"/>
          <Text variant="bodyMedium" style={styles.text}>{homeNoticeMessage(notice.kind, notice.savedAt, now)}</Text>
          {notice.kind === 'outage' ? <Button label={HOME_COPY.retry} variant="text" onPress={onRetry}/> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  text: {flexGrow: 1, flexShrink: 1, flexBasis: 200},
});
