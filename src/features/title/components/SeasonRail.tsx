import type {JSX} from 'react';
import {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import type {ShowSeasonSummary} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {seasonHref} from '@/core/navigation/hrefs';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ListItem} from '@/core/ui/components/ListItem';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {seasonCards, TITLE_COPY} from '../titleModel';

export interface SeasonRailProps {
  titleKey: TitleKey;
  seasons: readonly ShowSeasonSummary[];
  windowClass: WindowClass;
}

export function SeasonRail({titleKey, seasons, windowClass}: SeasonRailProps): JSX.Element | null {
  const theme = useTheme();
  const headerId = useId();
  const cards = seasonCards(seasons);
  if (cards.length === 0) return null;
  return (
    <View role="region" aria-labelledby={headerId} style={[styles.region, {gap: theme.space.xs}]}>
      <View style={railGutter(theme.layout.gutter[windowClass])}>
        <SectionHeader title={TITLE_COPY.seasons} nativeID={headerId}/>
      </View>
      <View role="list">
        {cards.map((card) => (
          <View role="listitem" key={card.seasonNumber}>
            <ListItem
              headline={card.label}
              supporting={card.meta === '' ? undefined : card.meta}
              trailing={{kind: 'chevron'}}
              href={seasonHref(titleKey, card.seasonNumber)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

export function SeasonsUnavailable({windowClass, onRetry}: {windowClass: WindowClass; onRetry: () => void}): JSX.Element {
  const theme = useTheme();
  const headerId = useId();
  return (
    <View role="region" aria-labelledby={headerId} style={[styles.region, {gap: theme.space.xs}]}>
      <View style={railGutter(theme.layout.gutter[windowClass])}>
        <SectionHeader title={TITLE_COPY.seasons} nativeID={headerId}/>
      </View>
      <ErrorState size="section" title={TITLE_COPY.releasesErrorTitle} body={TITLE_COPY.releasesErrorBody} onRetry={onRetry}/>
    </View>
  );
}

const styles = StyleSheet.create({
  region: {alignSelf: 'stretch'},
});
