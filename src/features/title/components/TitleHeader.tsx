import type {JSX, ReactNode} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {MovieGenre} from '@/core/domain/catalog';
import type {TitleSummary} from '@/core/domain/title';
import {searchHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Chip} from '@/core/ui/components/Chip';
import {railGutter} from '@/core/ui/components/Rail';
import {RatingBadge} from '@/core/ui/components/RatingBadge';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Heading, Text} from '@/core/ui/components/Text';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {TITLE_COPY} from '../titleModel';

export interface TitleHeaderProps {
  header: TitleSummary | null;
  meta: string;
  genres: readonly MovieGenre[] | null | undefined;
  windowClass: WindowClass;
  contentWidth?: number;
  onBackdropLayout?: (height: number) => void;
}

export const POSTER_WIDTH: Readonly<Record<WindowClass, number>> = {compact: 96, medium: 140, expanded: 220};
export const POSTER_OVERLAP = 48;
export const POSTER_RING = 2;
export const BACKDROP_MAX_HEIGHT = 480;
export const BACKDROP_ASPECT: Readonly<Record<WindowClass, number>> = {compact: 16 / 9, medium: 16 / 9, expanded: 21 / 9};

const GENRE_SKELETONS = 3;
const GENRE_SKELETON_WIDTH = 88;
const CHIP_HEIGHT = 32;

function GenreRow({windowClass, children}: {windowClass: WindowClass; children: ReactNode}) {
  const theme = useTheme();
  const padding = [railGutter(theme.layout.gutter[windowClass]), {paddingVertical: theme.space.xs}];
  if (windowClass === 'compact') {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.genres, {gap: theme.space.sm}, padding]}>
        {children}
      </ScrollView>
    );
  }
  return <View style={[styles.genres, styles.wrap, {gap: theme.space.sm}, padding]}>{children}</View>;
}

function Genres({genres, windowClass}: {genres: readonly MovieGenre[] | null | undefined; windowClass: WindowClass}) {
  if (genres === undefined) return null;
  if (genres === null) {
    return (
      <View aria-hidden>
        <GenreRow windowClass={windowClass}>
          {Array.from({length: GENRE_SKELETONS}, (_, index) => (
            <Skeleton key={index} shape="rect" width={GENRE_SKELETON_WIDTH} height={CHIP_HEIGHT} radius="small"/>
          ))}
        </GenreRow>
      </View>
    );
  }
  if (genres.length === 0) return null;
  return (
    <GenreRow windowClass={windowClass}>
      {genres.map((genre) => (
        genre.slug === null
          ? <Chip key={genre.name} kind="assist" label={genre.name}/>
          : <Chip key={genre.name} kind="assist" label={genre.name} href={searchHref({genre: genre.slug})}/>
      ))}
    </GenreRow>
  );
}

export function backdropHeight(windowClass: WindowClass, width: number): number {
  return Math.min(BACKDROP_MAX_HEIGHT, width / BACKDROP_ASPECT[windowClass]);
}

export function TitleHeader({header, meta, genres, windowClass, contentWidth, onBackdropLayout}: TitleHeaderProps): JSX.Element {
  const theme = useTheme();
  const expanded = windowClass === 'expanded';
  const posterWidth = POSTER_WIDTH[windowClass];
  const onLayout = (event: LayoutChangeEvent) => onBackdropLayout?.(event.nativeEvent.layout.height);

  return (
    <View>
      <View
        onLayout={onLayout}
        style={[styles.backdrop, {aspectRatio: BACKDROP_ASPECT[windowClass], maxHeight: BACKDROP_MAX_HEIGHT, backgroundColor: theme.colors.surfaceContainerHigh}]}
      >
        {header !== null && header.backdropPath !== null ? (
          <Artwork kind="backdrop" path={header.backdropPath} size={expanded ? 'w1280' : 'w780'} width="100%" alt="" decorative rounded="none" priority="high"/>
        ) : null}
      </View>
      <View style={[styles.column, {maxWidth: contentWidth}]}>
        <View style={[styles.identity, {gap: theme.space.lg}, railGutter(theme.layout.gutter[windowClass])]}>
          <View style={{marginTop: -POSTER_OVERLAP, padding: POSTER_RING, borderRadius: theme.shape.medium + POSTER_RING, backgroundColor: theme.colors.surface}}>
            {header === null ? (
              <Skeleton shape="rect" width={posterWidth} aspectRatio={2 / 3}/>
            ) : (
              <Artwork kind="poster" path={header.posterPath} size="w342" width={posterWidth} alt={`Poster for ${header.title}`} fallbackLabel={header.title} priority="high"/>
            )}
          </View>
          <View style={[styles.text, {paddingTop: theme.space.xs, gap: theme.space.xs}]}>
            {header === null ? (
              <View aria-busy style={{gap: theme.space.sm}}>
                <VisuallyHidden>{TITLE_COPY.loadingTitle}</VisuallyHidden>
                <Skeleton shape="text" width="85%" height={28}/>
                <Skeleton shape="text" width="55%" height={16}/>
              </View>
            ) : (
              <>
                <Heading level={1} variant={expanded ? 'headlineLarge' : 'headlineMedium'}>{header.title}</Heading>
                <View style={[styles.meta, {columnGap: theme.space.md}]}>
                  {meta === '' ? null : <Text variant="bodyMedium" color="onSurfaceVariant">{meta}</Text>}
                  <RatingBadge value={header.rating} size="medium" scale={header.type === 'movie'}/>
                </View>
              </>
            )}
          </View>
        </View>
        <View style={{paddingTop: theme.space.xs}}>
          <Genres genres={genres} windowClass={windowClass}/>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {width: '100%', overflow: 'hidden', justifyContent: 'center'},
  column: {width: '100%', alignSelf: 'center'},
  identity: {flexDirection: 'row', alignItems: 'flex-start'},
  text: {flex: 1, minWidth: 0},
  meta: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  genres: {flexDirection: 'row', alignItems: 'center'},
  wrap: {flexWrap: 'wrap'},
});
