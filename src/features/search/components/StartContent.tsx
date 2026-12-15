import type {ReactNode, Ref} from 'react';
import type {ScrollViewInstance} from 'react-native';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {MediaCard} from '@/core/ui/components/MediaCard';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import type {Trending} from '../hooks/useTrending';
import {useGutterStyle} from '../platform/gutter';
import {RowSkeletons} from './ResultStates';

export interface StartContentProps {
  chips: ReactNode;
  recent: readonly string[];
  trending: Trending;
  hydrated: boolean;
  watched: ReadonlySet<string>;
  onSelectRecent: (term: string) => void;
  onRemoveRecent: (term: string) => void;
  onClearRecent: () => void;
  onOpenTitle: (item: MediaCardItem) => void;
  scrollRef: Ref<ScrollViewInstance>;
}

const TRENDING_SKELETONS = 4;

export function StartContent({chips, recent, trending, hydrated, watched, onSelectRecent, onRemoveRecent, onClearRecent, onOpenTitle, scrollRef}: StartContentProps) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  let rows: ReactNode;
  if (!hydrated || trending.status === 'loading') {
    rows = <RowSkeletons count={TRENDING_SKELETONS} label={false}/>;
  } else if (trending.status === 'error' && trending.items.length === 0) {
    rows = <View style={gutter}><ErrorState size="inline" title={SEARCH_COPY.trendingError} onRetry={trending.retry}/></View>;
  } else {
    rows = (
      <View role="list" style={[gutter, {gap: theme.space.xs}]}>
        {trending.items.map((title) => (
          <View role="listitem" key={title.key}>
            <MediaCard item={{kind: 'title', title}} variant="row" width="100%" surface="search" showType watched={watched.has(title.key)} onOpen={onOpenTitle}/>
          </View>
        ))}
      </View>
    );
  }
  const showTrending = !hydrated || trending.status !== 'ready' || trending.items.length > 0;
  return (
    <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{paddingBottom: theme.space.xxl}}>
      <View dataSet={{searchResults: ''}}>
        {chips}
        {recent.length > 0 ? (
          <View style={{paddingTop: theme.space.sm}}>
            <View style={gutter}>
              <SectionHeader
                title={SEARCH_COPY.recent}
                trailing={<Button variant="text" label={SEARCH_COPY.clearAll} onPress={onClearRecent}/>}
              />
            </View>
            <View role="list" style={[gutter, styles.wrap, {gap: theme.space.sm, paddingVertical: theme.space.sm}]}>
              {recent.map((term) => (
                <View role="listitem" key={term}>
                  <Chip kind="input" label={term} onPress={() => onSelectRecent(term)} onRemove={() => onRemoveRecent(term)}/>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {showTrending ? (
          <View style={{paddingTop: theme.space.lg}}>
            <View style={gutter}>
              <SectionHeader title={SEARCH_COPY.trending}/>
            </View>
            {rows}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {flexDirection: 'row', flexWrap: 'wrap'},
});
