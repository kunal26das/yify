import {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import {CATALOG_GENRES} from '@/core/domain/catalog';
import {Chip} from '@/core/ui/components/Chip';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {useTheme} from '@/core/ui/theme/useTheme';
import {genreHref} from '../homeSections';
import {useSectionGutter} from '../hooks/useSectionGutter';

export interface GenresSectionProps {
  title: string;
}

export function GenresSection({title}: GenresSectionProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const headerId = useId();
  return (
    <View role="region" aria-labelledby={headerId} style={[gutter, {gap: theme.space.md}]}>
      <SectionHeader title={title} nativeID={headerId}/>
      <View role="list" style={[styles.wrap, {columnGap: theme.space.sm, rowGap: theme.space.lg}]}>
        {CATALOG_GENRES.map((genre) => (
          <View key={genre.slug} role="listitem" style={styles.item}>
            <Chip kind="assist" label={genre.name} href={genreHref(genre.slug)}/>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {flexDirection: 'row', flexWrap: 'wrap'},
  item: {flexDirection: 'row'},
});
