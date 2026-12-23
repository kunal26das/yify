import type {JSX} from 'react';
import {View} from 'react-native';
import {ListItem} from '@/core/ui/components/ListItem';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ANIME_ENTRY_COPY} from '../animeModel';
import {useAnimeAccess} from './access';

export const ANIME_HREF = '/anime';

export function AnimeEntry(): JSX.Element | null {
  const theme = useTheme();
  const {status} = useAnimeAccess();
  if (status !== 'allowed') return null;
  return (
    <View style={{paddingTop: theme.space.sm}}>
      <ListItem
        headline={ANIME_ENTRY_COPY.headline}
        supporting={ANIME_ENTRY_COPY.supporting}
        leading={{kind: 'icon', icon: 'tv'}}
        trailing={{kind: 'chevron'}}
        href={ANIME_HREF}
      />
    </View>
  );
}
