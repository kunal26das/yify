import {StyleSheet, View} from 'react-native';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HOME_COPY} from '../copy';
import {useSectionGutter} from '../hooks/useSectionGutter';
import {THUMB_ASPECT} from './HeroControls';
import {HERO_IMAGE_MAX_WIDTH, HERO_IMAGE_SHARE} from './HeroSlide';

export const HERO_SKELETON_THUMBS = 5;

export function HeroSkeleton({windowClass}: {windowClass: WindowClass | null}) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const touch = theme.layout.minTouchTarget;
  const image = <Skeleton shape="rect" width="100%" aspectRatio={16 / 9}/>;
  const text = (
    <View style={{gap: theme.space.sm}}>
      <Skeleton shape="text" width="70%" height={28}/>
      <Skeleton shape="text" width="45%"/>
      <Skeleton shape="text" width="30%"/>
      <Skeleton shape="text" width="100%"/>
      <Skeleton shape="text" width="92%"/>
      <Skeleton shape="text" width="60%"/>
      <View style={[styles.row, {gap: theme.space.sm, paddingTop: theme.space.sm}]}>
        <Skeleton shape="rect" width={136} height={40} radius="full"/>
        <Skeleton shape="rect" width={112} height={40} radius="full"/>
        <Skeleton shape="circle" width={40} height={40}/>
      </View>
    </View>
  );
  let layout;
  if (windowClass === null) {
    layout = (
      <View style={[styles.adaptive, {gap: theme.space.xl}]}>
        <View style={[styles.adaptiveImage, {maxWidth: HERO_IMAGE_MAX_WIDTH}]}>{image}</View>
        <View style={styles.adaptiveText}>{text}</View>
      </View>
    );
  } else if (windowClass === 'compact') {
    layout = <View style={{gap: theme.space.md}}>{image}{text}</View>;
  } else {
    layout = (
      <View style={[styles.wide, {gap: theme.space.xl}]}>
        <View style={styles.column}>{text}</View>
        <View style={[styles.image, {width: HERO_IMAGE_SHARE, maxWidth: HERO_IMAGE_MAX_WIDTH}]}>{image}</View>
      </View>
    );
  }
  return (
    <View aria-busy style={[gutter, {gap: theme.space.md}]}>
      <VisuallyHidden>{`Loading ${HOME_COPY.hero}`}</VisuallyHidden>
      {layout}
      <View style={[styles.row, styles.controls, {gap: theme.space.sm, height: touch}]}>
        {Array.from({length: HERO_SKELETON_THUMBS}, (_, index) => (
          <Skeleton key={index} shape="rect" width={Math.round(touch * THUMB_ASPECT)} height={touch} radius="small"/>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  controls: {justifyContent: 'center', overflow: 'hidden'},
  wide: {flexDirection: 'row', alignItems: 'center'},
  column: {flex: 1, minWidth: 0},
  image: {flexShrink: 0},
  adaptive: {flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center'},
  adaptiveImage: {flexGrow: 1, flexShrink: 1, flexBasis: 280},
  adaptiveText: {flexGrow: 999, flexShrink: 1, flexBasis: 360},
});
