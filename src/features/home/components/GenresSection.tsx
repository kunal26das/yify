import {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import type {Genre} from '@/core/domain/title';
import {Chip} from '@/core/ui/components/Chip';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {QueryStatus} from '../homeSections';
import {genreHref} from '../homeSections';
import {useSectionGutter} from '../hooks/useSectionGutter';

export const GENRE_SKELETON_WIDTHS: readonly number[] = [72, 104, 88, 64, 96, 80, 112, 72];

export interface GenresSectionProps {
  title: string;
  genres: readonly Genre[];
  status: QueryStatus;
  onRetry: () => void;
}

export function GenresSection({title, genres, status, onRetry}: GenresSectionProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const headerId = useId();
  const wrap = [styles.wrap, {columnGap: theme.space.sm, rowGap: theme.space.lg}];
  let content;
  if (status === 'ready') {
    content = (
      <View role="list" style={wrap}>
        {genres.map((genre) => (
          <View key={genre.id} role="listitem" style={styles.item}>
            <Chip kind="assist" label={genre.name} href={genreHref(genre)}/>
          </View>
        ))}
      </View>
    );
  } else if (status === 'error') {
    content = <ErrorState size="inline" title={`Couldn't load ${title}.`} onRetry={onRetry}/>;
  } else {
    content = (
      <View aria-busy style={wrap}>
        <VisuallyHidden>{`Loading ${title}`}</VisuallyHidden>
        {GENRE_SKELETON_WIDTHS.map((width, index) => (
          <Skeleton key={index} shape="rect" width={width} height={32} radius="small"/>
        ))}
      </View>
    );
  }
  return (
    <View role="region" aria-labelledby={headerId} style={[gutter, {gap: theme.space.md}]}>
      <SectionHeader title={title} nativeID={headerId}/>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {flexDirection: 'row', flexWrap: 'wrap'},
  item: {flexDirection: 'row'},
});
