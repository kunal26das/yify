import type {JSX} from 'react';
import {View} from 'react-native';
import {ListItem} from '@/core/ui/components/ListItem';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ANIME_ENTRY_COPY} from '../animeModel';
import {useAnimeLink} from './animeLink';

export function AnimeEntry(): JSX.Element | null {
  const theme = useTheme();
  const link = useAnimeLink();
  if (link === null) return null;
  return (
    <View style={{paddingTop: theme.space.sm}}>
      <ListItem
        headline={link.label}
        supporting={ANIME_ENTRY_COPY.supporting}
        leading={{kind: 'icon', icon: link.icon}}
        trailing={{kind: 'chevron'}}
        href={link.href}
      />
    </View>
  );
}
