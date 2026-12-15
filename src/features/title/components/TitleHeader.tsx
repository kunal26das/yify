import type {JSX} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {TitleDetails, TitleSummary} from '@/core/domain/title';
import {searchHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Chip} from '@/core/ui/components/Chip';
import {RatingBadge} from '@/core/ui/components/RatingBadge';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Heading, Text} from '@/core/ui/components/Text';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {titleMeta} from '../titleModel';

export interface TitleHeaderProps {
  header: TitleSummary | null;
  details: TitleDetails | null;
  windowClass: WindowClass;
  onBackdropHeight?: (height: number) => void;
}

export const POSTER_WIDTH: Readonly<Record<WindowClass, number>> = {compact: 96, medium: 140, expanded: 220};
export const POSTER_OVERLAP = 48;
export const POSTER_RING = 2;
export const BACKDROP_MAX_HEIGHT = 480;

const GENRE_SKELETONS = 3;

function Genres({details, windowClass}: {details: TitleDetails | null; windowClass: WindowClass}) {
  const theme = useTheme();
  const gutter = theme.layout.gutter[windowClass];
  if (details === null) {
    return (
      <View aria-hidden style={[styles.genreRow, {gap: theme.space.sm, paddingHorizontal: gutter, paddingVertical: theme.space.sm}]}>
        {Array.from({length: GENRE_SKELETONS}, (_, index) => <Skeleton key={index} shape="rect" width={88} height={32} radius="small"/>)}
      </View>
    );
  }
  if (details.genres.length === 0) return null;
  const chips = details.genres.map((genre) => (
    <Chip key={genre.id} kind="assist" label={genre.name} href={searchHref({type: details.type, genres: [genre.id]})}/>
  ));
  if (windowClass === 'compact') {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.genreRow, {gap: theme.space.sm, paddingHorizontal: gutter, paddingVertical: theme.space.sm}]}>
        {chips}
      </ScrollView>
    );
  }
  return <View style={[styles.genreRow, styles.wrap, {gap: theme.space.sm, paddingHorizontal: gutter, paddingVertical: theme.space.sm}]}>{chips}</View>;
}

export function TitleHeader({header, details, windowClass, onBackdropHeight}: TitleHeaderProps): JSX.Element {
  const theme = useTheme();
  const expanded = windowClass === 'expanded';
  const posterWidth = POSTER_WIDTH[windowClass];
  const meta = header === null ? '' : titleMeta(header, details);
  const onLayout = (event: LayoutChangeEvent) => onBackdropHeight?.(event.nativeEvent.layout.height);

  return (
    <View style={{gap: theme.space.sm}}>
      <View>
        <View
          onLayout={onLayout}
          style={[styles.backdrop, {aspectRatio: expanded ? 21 / 9 : 16 / 9, maxHeight: BACKDROP_MAX_HEIGHT, backgroundColor: theme.colors.surfaceContainerHigh}]}
        >
          {header !== null && header.backdropPath !== null ? (
            <Artwork kind="backdrop" path={header.backdropPath} size={expanded ? 'w1280' : 'w780'} width="100%" alt="" decorative rounded="none" priority="high"/>
          ) : null}
        </View>
        <View style={[styles.identity, {gap: theme.space.lg, paddingHorizontal: theme.layout.gutter[windowClass]}]}>
          <View style={{marginTop: -POSTER_OVERLAP, padding: POSTER_RING, borderRadius: theme.shape.medium + POSTER_RING, backgroundColor: theme.colors.surface}}>
            {header === null ? (
              <Skeleton shape="rect" width={posterWidth} aspectRatio={2 / 3}/>
            ) : (
              <Artwork kind="poster" path={header.posterPath} size="w342" width={posterWidth} alt={`Poster for ${header.title}`} fallbackLabel={header.title} priority="high"/>
            )}
          </View>
          <View style={[styles.text, {paddingTop: theme.space.md, gap: theme.space.xs}]}>
            {header === null ? (
              <View aria-busy style={{gap: theme.space.sm}}>
                <VisuallyHidden>Loading title</VisuallyHidden>
                <Skeleton shape="text" width="85%" height={28}/>
                <Skeleton shape="text" width="55%" height={16}/>
              </View>
            ) : (
              <>
                <Heading level={1} variant={expanded ? 'headlineLarge' : 'headlineMedium'}>{header.title}</Heading>
                <View style={[styles.meta, {columnGap: theme.space.md, rowGap: theme.space.xs}]}>
                  {meta === '' ? null : <Text variant="bodyMedium" color="onSurfaceVariant">{meta}</Text>}
                  <RatingBadge value={header.rating} votes={header.voteCount} size="medium"/>
                </View>
              </>
            )}
          </View>
        </View>
      </View>
      <Genres details={details} windowClass={windowClass}/>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {width: '100%', overflow: 'hidden', justifyContent: 'center'},
  identity: {flexDirection: 'row', alignItems: 'flex-start'},
  text: {flex: 1, minWidth: 0},
  meta: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  genreRow: {flexDirection: 'row', alignItems: 'center'},
  wrap: {flexWrap: 'wrap'},
});
