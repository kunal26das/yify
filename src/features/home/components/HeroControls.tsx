import {useEffect, useRef} from 'react';
import type {ScrollViewInstance} from 'react-native';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {CatalogHeroItem} from '@/core/domain/catalog';
import {toggleProps} from '@/core/ui/a11y';
import {Artwork} from '@/core/ui/components/Artwork';
import {Button} from '@/core/ui/components/Button';
import {IconButton} from '@/core/ui/components/IconButton';
import {Touchable} from '@/core/ui/components/Touchable';
import {useMotion} from '@/core/ui/theme/motion';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HOME_COPY, heroThumbLabel} from '../copy';

export const THUMB_ASPECT = 16 / 9;

export interface HeroControlsProps {
  heroes: readonly CatalogHeroItem[];
  index: number;
  paused: boolean;
  canRotate: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onSelect: (index: number) => void;
  onTogglePause: () => void;
}

export function HeroControls({heroes, index, paused, canRotate, onPrevious, onNext, onSelect, onTogglePause}: HeroControlsProps) {
  const theme = useTheme();
  const {reduceMotion} = useMotion();
  const strip = useRef<ScrollViewInstance>(null);
  const thumbHeight = theme.layout.minTouchTarget;
  const thumbWidth = Math.round(thumbHeight * THUMB_ASPECT);
  const gap = theme.space.sm;

  useEffect(() => {
    strip.current?.scrollTo?.({x: Math.max(0, (index - 1) * (thumbWidth + gap)), y: 0, animated: !reduceMotion});
  }, [index, thumbWidth, gap, reduceMotion]);

  return (
    <View style={[styles.row, {gap: theme.space.sm}]}>
      {canRotate ? (
        <Button
          variant="text"
          label={paused ? HOME_COPY.play : HOME_COPY.pause}
          icon={paused ? 'play_arrow' : undefined}
          accessibilityLabel={paused ? HOME_COPY.playLabel : HOME_COPY.pauseLabel}
          onPress={onTogglePause}
        />
      ) : null}
      <IconButton icon="chevron_left" label={HOME_COPY.previousTitle} onPress={onPrevious}/>
      <ScrollView
        ref={strip}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={[styles.thumbs, {gap}]}
      >
        {heroes.map((hero, position) => {
          const selected = position === index;
          return (
            <Touchable
              key={hero.key}
              {...toggleProps(selected)}
              aria-label={heroThumbLabel(hero.title)}
              onPress={() => onSelect(position)}
              shape="small"
              style={{
                width: thumbWidth,
                height: thumbHeight,
                borderWidth: 2,
                borderColor: selected ? theme.colors.primary : theme.colors.outlineVariant,
                opacity: selected ? 1 : 0.6,
                overflow: 'hidden',
              }}
            >
              <Artwork kind="backdrop" path={hero.backdropPath ?? hero.posterPath} size="w300" width="100%" alt="" decorative rounded="none"/>
            </Touchable>
          );
        })}
      </ScrollView>
      <IconButton icon="chevron_right" label={HOME_COPY.nextTitle} onPress={onNext}/>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  strip: {flex: 1},
  thumbs: {flexGrow: 1, justifyContent: 'center', alignItems: 'center'},
});
