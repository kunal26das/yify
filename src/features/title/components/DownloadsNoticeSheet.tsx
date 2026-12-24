import type {JSX} from 'react';
import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {Sheet} from '@/core/ui/components/Sheet';
import {Tag} from '@/core/ui/components/Tag';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {NoticeRelease} from '../titleModel';
import {NOTICE_COPY, swarmLine} from '../titleModel';

export interface DownloadsNoticeSheetProps {
  release: NoticeRelease | null;
  onClose: () => void;
}

function ReleaseLine({release}: {release: NoticeRelease}) {
  const theme = useTheme();
  return (
    <View style={[styles.line, {gap: theme.space.sm, padding: theme.space.md, borderRadius: theme.shape.medium, backgroundColor: theme.colors.surfaceContainerHighest}]}>
      <Tag label={release.quality}/>
      <View style={[styles.grow, {gap: theme.space.xxs}]}>
        <Text variant="labelLarge" numberOfLines={1} style={styles.capitalized}>{release.label}</Text>
        <Text variant="bodySmall" color="onSurfaceVariant">{[release.size, swarmLine(release.seeds, release.peers)].filter((part) => part !== '').join(' · ')}</Text>
      </View>
    </View>
  );
}

export function DownloadsNoticeSheet({release, onClose}: DownloadsNoticeSheetProps): JSX.Element {
  const theme = useTheme();
  const [shown, setShown] = useState<NoticeRelease | null>(release);
  if (release !== null && release !== shown) setShown(release);
  return (
    <Sheet open={release !== null} onClose={onClose} title={NOTICE_COPY.title} footer={<Button label={NOTICE_COPY.dismiss} onPress={onClose}/>}>
      <View style={{gap: theme.space.lg}}>
        <Icon name="info" size={24} color="primary"/>
        {shown === null ? null : <ReleaseLine release={shown}/>}
        <Text variant="bodyMedium" color="onSurfaceVariant">{NOTICE_COPY.purpose}</Text>
        <Text variant="bodyMedium" color="onSurfaceVariant">{NOTICE_COPY.safety}</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  line: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
  capitalized: {textTransform: 'capitalize'},
});
