import type {JSX} from 'react';
import {StyleSheet, View} from 'react-native';
import type {EpisodeRelease} from '@/core/domain/catalog';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {episodeCode, episodeLabel, episodeMeta} from '../titleModel';

export interface EpisodeRowProps {
  episode: EpisodeRelease;
}

export function EpisodeRow({episode}: EpisodeRowProps): JSX.Element {
  const theme = useTheme();
  const meta = episodeMeta(episode);
  return (
    <View role="group" aria-label={episodeLabel(episode)} style={[styles.row, {gap: theme.space.lg, paddingVertical: theme.space.sm}]}>
      <View style={[styles.code, {borderRadius: theme.shape.small, backgroundColor: theme.colors.surfaceContainerHigh, paddingHorizontal: theme.space.sm, paddingVertical: theme.space.xs}]}>
        <Text variant="labelLarge" aria-hidden>{episodeCode(episode)}</Text>
      </View>
      <View style={[styles.text, {gap: theme.space.xxs}]} aria-hidden>
        <Text variant="bodyMedium" numberOfLines={2}>{episode.name}</Text>
        {meta === '' ? null : <Text variant="bodySmall" color="onSurfaceVariant">{meta}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  code: {minWidth: 72, alignItems: 'center'},
  text: {flex: 1, minWidth: 0},
});
