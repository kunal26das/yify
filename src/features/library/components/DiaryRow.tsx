import {StyleSheet, View} from 'react-native';
import type {DiaryEntry} from '@/core/domain/library';
import {Artwork} from '@/core/ui/components/Artwork';
import {Badge} from '@/core/ui/components/Badge';
import {IconButton} from '@/core/ui/components/IconButton';
import {LEGACY_META} from '@/core/ui/components/MediaCard';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import {isLegacyKey} from '@/core/domain/keys';
import {firstLine, ratingLabel, watchedLabel} from '../diaryView';
import {RatingStars} from './RatingStars';

export interface DiaryRowProps {
  entry: DiaryEntry;
  onPress: () => void;
  onQuickActions: () => void;
}

export const DIARY_POSTER = {width: 56, height: 84} as const;

export function diaryRowName(entry: DiaryEntry): string {
  const parts = [entry.snapshot.title, watchedLabel(entry.watchedOn)];
  if (entry.rating !== null) parts.push(ratingLabel(entry.rating));
  if (entry.rewatch) parts.push('Rewatch');
  return parts.join(', ');
}

export function DiaryRow({entry, onPress, onQuickActions}: DiaryRowProps) {
  const theme = useTheme();
  const note = firstLine(entry.note);
  const legacy = isLegacyKey(entry.key);
  return (
    <View style={styles.root}>
      <Touchable
        onPress={onPress}
        onLongPress={onQuickActions}
        aria-label={diaryRowName(entry)}
        accessibilityActions={[{name: 'moreActions', label: 'More actions'}]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'moreActions') onQuickActions();
        }}
        shape="medium"
        style={[styles.row, {gap: theme.space.lg, paddingVertical: theme.space.sm, paddingRight: theme.layout.minTouchTarget}]}
      >
        <Artwork kind="poster" path={entry.snapshot.posterPath} size="w154" width={DIARY_POSTER.width} alt="" decorative rounded="small"/>
        <View style={[styles.texts, {gap: theme.space.xxs}]}>
          <Text variant="titleMedium" numberOfLines={2}>{entry.snapshot.title}</Text>
          <Text variant="bodySmall" color="onSurfaceVariant">{legacy ? `${watchedLabel(entry.watchedOn)} · ${LEGACY_META}` : watchedLabel(entry.watchedOn)}</Text>
          {entry.rating !== null || entry.rewatch ? (
            <View style={[styles.meta, {gap: theme.space.sm}]}>
              {entry.rating === null ? null : <RatingStars rating={entry.rating}/>}
              {entry.rewatch ? <Badge size="small" label="Rewatch"/> : null}
            </View>
          ) : null}
          {note.length > 0 ? <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={1}>{note}</Text> : null}
        </View>
      </Touchable>
      <View style={styles.more}>
        <IconButton icon="more_vert" label={`More actions for ${entry.snapshot.title}`} onPress={onQuickActions}/>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {position: 'relative'},
  row: {flexDirection: 'row', alignItems: 'center'},
  texts: {flex: 1, minWidth: 0},
  meta: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  more: {position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center'},
});
