import type {JSX} from 'react';
import {useId} from 'react';
import {FlatList, StyleSheet, View} from 'react-native';
import type {TitleKey} from '@/core/domain/keys';
import type {SeasonSummary} from '@/core/domain/title';
import {seasonHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {SeasonCard} from '../titleModel';
import {seasonCards, TITLE_COPY} from '../titleModel';

export interface SeasonRailProps {
  titleKey: TitleKey;
  slug: string;
  seasons: readonly SeasonSummary[];
  windowClass: WindowClass;
}

export function SeasonRail({titleKey, slug, seasons, windowClass}: SeasonRailProps): JSX.Element | null {
  const theme = useTheme();
  const headerId = useId();
  const cards = seasonCards(seasons);
  if (cards.length === 0) return null;
  const width = theme.layout.railPosterWidth[windowClass];
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  const renderItem = ({item}: {item: SeasonCard}) => (
    <View role="listitem">
      <Touchable
        href={seasonHref(titleKey, slug, item.seasonNumber)}
        aria-label={item.meta === '' ? item.label : `${item.label}, ${item.meta}`}
        shape="medium"
        style={[styles.card, {width, gap: theme.space.sm}]}
      >
        <Artwork kind="poster" path={item.posterPath} size="w342" width="100%" alt="" decorative fallbackLabel={item.label}/>
        <View>
          <Text variant="titleSmall" numberOfLines={2}>{item.label}</Text>
          {item.meta === '' ? null : <Text variant="bodySmall" color="onSurfaceVariant" numberOfLines={1}>{item.meta}</Text>}
        </View>
      </Touchable>
    </View>
  );
  return (
    <View role="region" aria-labelledby={headerId} style={[styles.region, {gap: theme.space.sm}]}>
      <View style={gutter}>
        <SectionHeader title={TITLE_COPY.seasons} nativeID={headerId}/>
      </View>
      <FlatList
        horizontal
        data={cards}
        keyExtractor={(card) => String(card.seasonNumber)}
        renderItem={renderItem}
        role="list"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[{gap: theme.space.md}, gutter]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  region: {alignSelf: 'stretch'},
  card: {flexDirection: 'column'},
});
