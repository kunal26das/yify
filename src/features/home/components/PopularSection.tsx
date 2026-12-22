import {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import type {EntryKey, MediaType} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import type {SegmentOption} from '@/core/ui/components/SegmentedButton';
import {SegmentedButton} from '@/core/ui/components/SegmentedButton';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HOME_COPY} from '../copy';
import type {HomeSection} from '../homeSections';
import {POPULAR_TITLES} from '../homeSections';
import {useSectionGutter} from '../hooks/useSectionGutter';
import {NO_RAIL_ITEMS, railItems} from '../railItems';
import {setPopularType} from '../stores/homeUi';

export const POPULAR_TOGGLE_MAX_WIDTH = 360;

const LABELS: Readonly<Record<MediaType, string>> = {movie: HOME_COPY.popularMovies, tv: HOME_COPY.popularTv};

export interface PopularSectionProps {
  section: Extract<HomeSection, {kind: 'popular'}>;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

export function PopularSection({section, watched, mounted, onOpen}: PopularSectionProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const titles = mounted ? section.rail?.items : undefined;
  const items = useMemo(() => (titles === undefined ? NO_RAIL_ITEMS : railItems(titles, watched)), [titles, watched]);
  const options = useMemo<SegmentOption<MediaType>[]>(
    () => section.options.map((value) => ({value, label: LABELS[value]})),
    [section.options],
  );
  return (
    <View style={{gap: theme.space.md}}>
      {options.length > 1 ? (
        <View style={gutter}>
          <View style={[styles.toggle, {maxWidth: POPULAR_TOGGLE_MAX_WIDTH}]}>
            <SegmentedButton value={section.selected} options={options} onChange={setPopularType} accessibilityLabel={HOME_COPY.popularToggle}/>
          </View>
        </View>
      ) : null}
      <Rail
        title={POPULAR_TITLES[section.selected]}
        items={items}
        status={titles === undefined ? 'loading' : 'ready'}
        seeAll={{href: section.seeAll}}
        surface="home"
        onOpen={onOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({toggle: {width: '100%'}});
