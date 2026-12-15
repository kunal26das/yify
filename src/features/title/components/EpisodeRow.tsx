import type {JSX} from 'react';
import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import type {Episode} from '@/core/domain/title';
import {Artwork} from '@/core/ui/components/Artwork';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import {episodeLabel, episodeMeta, episodeOverview, episodeTitle} from '../titleModel';

export interface EpisodeRowProps {
  episode: Episode;
  today: string;
}

export const EPISODE_STILL_WIDTH = 120;
export const EPISODE_OVERVIEW_LINES = 3;

export function EpisodeRow({episode, today}: EpisodeRowProps): JSX.Element {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const meta = episodeMeta(episode, today);
  const overview = episodeOverview(episode, today);
  return (
    <Touchable
      onPress={() => setExpanded((value) => !value)}
      aria-expanded={expanded}
      aria-label={episodeLabel(episode, today)}
      shape="medium"
      style={[styles.row, {gap: theme.space.lg, paddingVertical: theme.space.sm}]}
    >
      <Artwork kind="still" path={episode.stillPath} size="w300" width={EPISODE_STILL_WIDTH} alt="" decorative rounded="small"/>
      <View style={[styles.text, {gap: theme.space.xxs}]}>
        <Text variant="titleMedium" numberOfLines={expanded ? undefined : 2}>{episodeTitle(episode)}</Text>
        {meta === '' ? null : <Text variant="bodySmall" color="onSurfaceVariant">{meta}</Text>}
        {overview === '' ? null : (
          <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={expanded ? undefined : EPISODE_OVERVIEW_LINES}>{overview}</Text>
        )}
      </View>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  text: {flex: 1, minWidth: 0},
});
