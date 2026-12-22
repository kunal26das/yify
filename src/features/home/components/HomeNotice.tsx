import {useState} from 'react';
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
  onRetry: () => void;
}

function NoticeBanner({notice, onRetry}: {notice: Notice; onRetry: () => void}) {
  const theme = useTheme();
  const [shownAt] = useState(() => Date.now());
  return (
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
      <Text variant="bodyMedium" style={styles.text}>{homeNoticeMessage(notice.kind, notice.savedAt, shownAt)}</Text>
      {notice.kind === 'outage' ? <Button label={HOME_COPY.retry} variant="text" onPress={onRetry}/> : null}
    </View>
  );
}

export function HomeNotice({notice, onRetry}: HomeNoticeProps) {
  const gutter = useSectionGutter();
  return (
    <View role="status" aria-live="polite" style={gutter}>
      {notice === null ? null : <NoticeBanner key={`${notice.kind}:${notice.savedAt}`} notice={notice} onRetry={onRetry}/>}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  text: {flexGrow: 1, flexShrink: 1, flexBasis: 200},
});
