import {memo, useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import type {CatalogHeroItem, MovieTitle} from '@/core/domain/catalog';
import type {Video} from '@/core/domain/title';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {mediaHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {IconButton} from '@/core/ui/components/IconButton';
import {isRatingShown, ratingLabel} from '@/core/ui/components/RatingBadge';
import {Heading, Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {formatRating} from '@/core/ui/format';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useInWatchlist} from '@/features/library/public/watchlist';
import {HOME_COPY, heroSlideLabel, heroWatchlistLabel} from '../copy';
import {featuredMetaParts} from '../featuredMeta';
import {toggleFeaturedWatchlist} from '../featuredWatchlist';

export const HERO_IMAGE_SHARE = '44%';
export const HERO_IMAGE_MAX_WIDTH = 520;
export const HERO_OVERVIEW_LINES = 3;
export const HERO_GENRES = 2;

export interface HeroTrailer {
  hero: CatalogHeroItem;
  video: Video;
  backdropPath: string | null;
}

export interface HeroSlideProps {
  hero: CatalogHeroItem;
  position: number;
  count: number;
  width: number | null;
  windowClass: WindowClass;
  selected: boolean;
  near: boolean;
  details: MovieTitle | null;
  onOpen: (item: MediaCardItem) => void;
  onPlayTrailer: (trailer: HeroTrailer) => void;
}

export function heroGenres(hero: CatalogHeroItem): string | null {
  const names = hero.genres.slice(0, HERO_GENRES).map((genre) => genre.name).filter((name) => name.length > 0);
  return names.length === 0 ? null : names.join(' / ');
}

function Score({rating}: {rating: number}) {
  const theme = useTheme();
  return (
    <View role="img" aria-label={ratingLabel(rating)} style={[styles.row, {gap: theme.space.xxs}]}>
      <Icon name="star" size={18} filled color="ratingStar"/>
      <Text variant="labelLarge" aria-hidden>{formatRating(rating)}</Text>
    </View>
  );
}

function MetaRow({hero, parts}: {hero: CatalogHeroItem; parts: readonly string[]}) {
  const theme = useTheme();
  const rating = isRatingShown(hero.rating, hero.voteCount) ? hero.rating : null;
  if (rating === null && parts.length === 0) return null;
  return (
    <View style={[styles.meta, {columnGap: theme.space.md, rowGap: theme.space.xxs}]}>
      {rating === null ? null : <Score rating={rating}/>}
      {parts.map((part) => <Text key={part} variant="bodyMedium" color="onSurfaceVariant">{part}</Text>)}
    </View>
  );
}

function HeroSlideView({hero, position, count, width, windowClass, selected, near, details, onOpen, onPlayTrailer}: HeroSlideProps) {
  const theme = useTheme();
  const inWatchlist = useInWatchlist(hero.key);
  const item = useMemo<MediaCardItem>(() => ({kind: 'title', title: hero}), [hero]);
  const href = mediaHref(item);
  const trailer = details?.trailer ?? hero.trailer;
  const backdrop = details?.screenshots[0] ?? hero.backdropPath;
  const parts = featuredMetaParts(hero, details);
  const genres = heroGenres(hero);
  const wide = windowClass !== 'compact';
  const open = () => onOpen(item);

  const artwork = (
    <Artwork kind="backdrop" path={near ? backdrop : null} size="w780" width="100%" alt="" decorative priority={selected ? 'high' : 'low'}/>
  );
  const title = (
    <Heading level={2} variant={wide ? 'displaySmall' : 'headlineSmall'} numberOfLines={wide ? 3 : 2}>{hero.title}</Heading>
  );
  const actions = (
    <View style={[styles.actions, {gap: theme.space.sm}]}>
      {trailer === null ? null : (
        <Button label={HOME_COPY.playTrailer} icon="play_arrow" focusable={selected} onPress={() => onPlayTrailer({hero, video: trailer, backdropPath: backdrop})}/>
      )}
      <Button variant="tonal" label={HOME_COPY.moreInfo} href={href} focusable={selected} onPress={open}/>
      <IconButton
        icon={inWatchlist ? 'bookmark' : 'bookmark_add'}
        label={heroWatchlistLabel(hero.title, inWatchlist)}
        variant="outlined"
        selected={inWatchlist}
        focusable={selected}
        onPress={() => toggleFeaturedWatchlist(hero, inWatchlist)}
      />
    </View>
  );

  const slideProps = {
    role: 'group' as const,
    'aria-label': heroSlideLabel(position, count),
    'aria-hidden': !selected,
    importantForAccessibility: selected ? 'auto' as const : 'no-hide-descendants' as const,
  };

  if (!wide) {
    return (
      <View {...slideProps} style={[width === null ? styles.fill : {width}, {gap: theme.space.lg}]}>
        <Touchable href={href} onPress={open} focusable={selected} shape="medium" style={{gap: theme.space.md}}>
          {artwork}
          <View style={{gap: theme.space.xs}}>
            {title}
            <MetaRow hero={hero} parts={parts}/>
            {genres === null ? null : <Text variant="labelLarge" color="primary" numberOfLines={1}>{genres}</Text>}
            {hero.overview ? <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={HERO_OVERVIEW_LINES}>{hero.overview}</Text> : null}
          </View>
        </Touchable>
        {actions}
      </View>
    );
  }

  return (
    <View {...slideProps} style={[width === null ? styles.fill : {width}, styles.wide, {gap: theme.space.xl}]}>
      <View style={[styles.column, {gap: theme.space.lg}]}>
        <Touchable href={href} onPress={open} focusable={selected} shape="small" style={{gap: theme.space.sm}}>
          {title}
          <MetaRow hero={hero} parts={parts}/>
          {genres === null ? null : <Text variant="labelLarge" color="primary" numberOfLines={1}>{genres}</Text>}
          {hero.overview ? <Text variant="bodyLarge" color="onSurfaceVariant" numberOfLines={HERO_OVERVIEW_LINES}>{hero.overview}</Text> : null}
        </Touchable>
        {actions}
      </View>
      <Touchable
        href={href}
        onPress={open}
        aria-hidden
        tabIndex={-1}
        focusable={false}
        shape="medium"
        style={[styles.image, {width: HERO_IMAGE_SHARE, maxWidth: HERO_IMAGE_MAX_WIDTH}]}
      >
        {artwork}
      </Touchable>
    </View>
  );
}

export const HeroSlide = memo(HeroSlideView);

const styles = StyleSheet.create({
  fill: {width: '100%'},
  row: {flexDirection: 'row', alignItems: 'center'},
  meta: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  actions: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  wide: {flexDirection: 'row', alignItems: 'center'},
  column: {flex: 1, minWidth: 0},
  image: {flexShrink: 0},
});
