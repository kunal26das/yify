import {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import type {HeroItem} from '@/core/domain/api';
import type {TitleDetails} from '@/core/domain/title';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {mediaHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {mediaCardFacts, mediaCardName} from '@/core/ui/components/MediaCard';
import {isRatingShown} from '@/core/ui/components/RatingBadge';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Heading, Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {formatRating} from '@/core/ui/format';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useInWatchlist} from '@/features/library/public/watchlist';
import {HOME_COPY} from '../copy';
import {featuredMetaParts} from '../featuredMeta';
import {toggleFeaturedWatchlist} from '../featuredWatchlist';
import {useSectionGutter} from '../hooks/useSectionGutter';

export const FEATURED_IMAGE_SHARE = '40%';
export const FEATURED_IMAGE_MAX_WIDTH = 400;
export const FEATURED_OVERVIEW_LINES = 2;

export interface FeaturedTitleProps {
  hero: HeroItem;
  details: TitleDetails | null;
  windowClass: WindowClass;
  onOpen: (item: MediaCardItem) => void;
  onPlayTrailer: (hero: HeroItem) => void;
}

export function featuredName(hero: HeroItem): string {
  return `${HOME_COPY.featuredEyebrow}: ${mediaCardName(mediaCardFacts({kind: 'title', title: hero}))}`;
}

function MetaLine({parts, rating, votes}: {parts: readonly string[]; rating: number | null; votes: number | null}) {
  const theme = useTheme();
  const shown = isRatingShown(rating, votes) ? rating : null;
  if (parts.length === 0 && shown === null) return null;
  return (
    <View style={[styles.meta, {columnGap: theme.space.xs}]}>
      {parts.length > 0 ? <Text variant="bodySmall" color="onSurfaceVariant">{parts.join(' · ')}</Text> : null}
      {shown !== null ? (
        <>
          {parts.length > 0 ? <Text variant="bodySmall" color="onSurfaceVariant">·</Text> : null}
          <Icon name="star" size={18} filled color="ratingStar"/>
          <Text variant="bodySmall" color="onSurfaceVariant">{formatRating(shown)}</Text>
        </>
      ) : null}
    </View>
  );
}

function FeaturedActions({hero, onPlayTrailer}: {hero: HeroItem; onPlayTrailer: (hero: HeroItem) => void}) {
  const theme = useTheme();
  const inWatchlist = useInWatchlist(hero.key);
  return (
    <View style={[styles.actions, {gap: theme.space.sm}]}>
      {hero.trailer ? <Button label={HOME_COPY.playTrailer} icon="play_arrow" onPress={() => onPlayTrailer(hero)}/> : null}
      <Button
        variant="tonal"
        label={inWatchlist ? HOME_COPY.onWatchlist : HOME_COPY.watchlist}
        icon={inWatchlist ? 'bookmark' : 'bookmark_add'}
        pressed={inWatchlist}
        onPress={() => toggleFeaturedWatchlist(hero, inWatchlist)}
      />
    </View>
  );
}

export function FeaturedTitle({hero, details, windowClass, onOpen, onPlayTrailer}: FeaturedTitleProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const item = useMemo<MediaCardItem>(() => ({kind: 'title', title: hero}), [hero]);
  const href = mediaHref(item);
  const name = featuredName(hero);
  const parts = featuredMetaParts(hero, details);
  const open = () => onOpen(item);
  const wide = windowClass !== 'compact';
  const artwork = (
    <Artwork kind="backdrop" path={hero.backdropPath} size="w780" width="100%" alt="" decorative fallbackLabel={hero.title} priority="high"/>
  );
  const eyebrow = <Text variant="labelMedium" color="onSurfaceVariant">{HOME_COPY.featuredEyebrow}</Text>;
  const meta = <MetaLine parts={parts} rating={hero.rating} votes={hero.voteCount}/>;

  if (!wide) {
    return (
      <View style={[gutter, {gap: theme.space.lg}]}>
        <Touchable href={href} onPress={open} aria-label={name} shape="medium" style={{gap: theme.space.md}}>
          {artwork}
          <View style={{gap: theme.space.xs}}>
            {eyebrow}
            <Heading level={2} variant="headlineSmall" numberOfLines={2}>{hero.title}</Heading>
            {meta}
          </View>
        </Touchable>
        <FeaturedActions hero={hero} onPlayTrailer={onPlayTrailer}/>
      </View>
    );
  }

  return (
    <View style={[gutter, styles.row, {gap: theme.space.xl}]}>
      <View style={[styles.column, {gap: theme.space.lg}]}>
        <Touchable href={href} onPress={open} aria-label={name} shape="small" style={{gap: theme.space.xs}}>
          {eyebrow}
          <Heading level={2} variant="displaySmall" numberOfLines={2}>{hero.title}</Heading>
          {meta}
          {hero.overview ? <Text variant="bodyLarge" color="onSurfaceVariant" numberOfLines={FEATURED_OVERVIEW_LINES}>{hero.overview}</Text> : null}
        </Touchable>
        <FeaturedActions hero={hero} onPlayTrailer={onPlayTrailer}/>
      </View>
      <Touchable
        href={href}
        onPress={open}
        aria-hidden
        tabIndex={-1}
        focusable={false}
        shape="medium"
        style={[styles.image, {width: FEATURED_IMAGE_SHARE, maxWidth: FEATURED_IMAGE_MAX_WIDTH}]}
      >
        {artwork}
      </Touchable>
    </View>
  );
}

export function FeaturedSkeleton({windowClass}: {windowClass: WindowClass | null}) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const image = <Skeleton shape="rect" width="100%" aspectRatio={16 / 9}/>;
  const text = (
    <View style={{gap: theme.space.sm}}>
      <Skeleton shape="text" width={112}/>
      <Skeleton shape="text" width="70%" height={24}/>
      <Skeleton shape="text" width="45%"/>
      <View style={[styles.actions, {gap: theme.space.sm, paddingTop: theme.space.sm}]}>
        <Skeleton shape="rect" width={136} height={40} radius="full"/>
        <Skeleton shape="rect" width={124} height={40} radius="full"/>
      </View>
    </View>
  );
  let layout;
  if (windowClass === null) {
    layout = (
      <View style={[styles.adaptive, {gap: theme.space.xl}]}>
        <View style={[styles.adaptiveImage, {maxWidth: FEATURED_IMAGE_MAX_WIDTH}]}>{image}</View>
        <View style={styles.adaptiveText}>{text}</View>
      </View>
    );
  } else if (windowClass === 'compact') {
    layout = <View style={{gap: theme.space.md}}>{image}{text}</View>;
  } else {
    layout = (
      <View style={[styles.row, {gap: theme.space.xl}]}>
        <View style={styles.column}>{text}</View>
        <View style={[styles.image, {width: FEATURED_IMAGE_SHARE, maxWidth: FEATURED_IMAGE_MAX_WIDTH}]}>{image}</View>
      </View>
    );
  }
  return (
    <View aria-busy style={gutter}>
      <VisuallyHidden>{`Loading ${HOME_COPY.featuredEyebrow}`}</VisuallyHidden>
      {layout}
    </View>
  );
}

const styles = StyleSheet.create({
  meta: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  actions: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  row: {flexDirection: 'row', alignItems: 'center'},
  column: {flex: 1, minWidth: 0},
  image: {flexShrink: 0},
  adaptive: {flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center'},
  adaptiveImage: {flexGrow: 1, flexShrink: 1, flexBasis: 280},
  adaptiveText: {flexGrow: 999, flexShrink: 1, flexBasis: 360},
});
