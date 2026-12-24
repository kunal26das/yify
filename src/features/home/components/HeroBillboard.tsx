import {useIsFocused} from 'expo-router';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance} from 'react-native';
import {ScrollView, View} from 'react-native';
import type {CatalogHeroItem} from '@/core/domain/catalog';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {usePlayerOpen} from '@/core/ui/overlays';
import {useMotion} from '@/core/ui/theme/motion';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HOME_COPY} from '../copy';
import {heroRotates, loopedSlides, nearSlide, nextIndex, previousIndex, ROTATE_MS, SCROLL_IDLE_MS, SETTLE_MS, slideAt, slideIndex} from '../heroRotation';
import {useFeaturedDetails} from '../hooks/useFeaturedDetails';
import {useForeground} from '../hooks/useForeground';
import {useSectionGutter} from '../hooks/useSectionGutter';
import {HeroControls} from './HeroControls';
import type {HeroTrailer} from './HeroSlide';
import {HeroSlide} from './HeroSlide';

export type {HeroTrailer};

export interface HeroBillboardProps {
  heroes: readonly CatalogHeroItem[];
  windowClass: WindowClass;
  visible: boolean;
  onOpen: (item: MediaCardItem) => void;
  onPlayTrailer: (trailer: HeroTrailer) => void;
}

type Direction = 'forward' | 'backward';

export function HeroBillboard({heroes, windowClass, visible, onOpen, onPlayTrailer}: HeroBillboardProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const focused = useIsFocused();
  const foreground = useForeground();
  const playerOpen = usePlayerOpen();
  const {reduceMotion} = useMotion();
  const count = heroes.length;
  const slides = useMemo(() => loopedSlides(heroes), [heroes]);
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const current = useRef(0);
  const offset = useRef(0);
  const target = useRef<number | null>(null);
  const draggingNow = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selected = count === 0 ? 0 : Math.min(index, count - 1);
  const shown = visible && focused && foreground;
  const rotating = heroRotates({count, visible, focused, foreground, playerOpen, reducedMotion: reduceMotion, paused, holding: dragging || hovered || focusWithin});
  const details = useFeaturedDetails(heroes, shown ? selected : null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const select = useCallback((real: number) => {
    current.current = real;
    setIndex(real);
  }, []);

  const scrollTo = useCallback((slide: number, animated: boolean) => {
    if (width <= 0) return;
    if (!animated) offset.current = slide * width;
    scroller.current?.scrollTo?.({x: slide * width, y: 0, animated});
  }, [width]);

  const settle = useCallback(() => {
    clearTimer();
    if (width <= 0 || count === 0) return;
    const slide = target.current ?? slideAt(offset.current, width, count);
    target.current = null;
    const real = slideIndex(slide, count);
    select(real);
    if (slide !== real || Math.abs(offset.current - slide * width) > 0.5) scrollTo(real, false);
  }, [clearTimer, width, count, select, scrollTo]);

  const settleLater = useCallback((delay: number) => {
    clearTimer();
    timer.current = setTimeout(settle, delay);
  }, [clearTimer, settle]);

  const goTo = useCallback((real: number, direction: Direction | null) => {
    if (count === 0) return;
    const from = current.current;
    select(real);
    if (width <= 0) return;
    clearTimer();
    if (reduceMotion || direction === null || count === 1) {
      target.current = null;
      scrollTo(real, false);
      return;
    }
    let slide = real;
    if (direction === 'forward' && real === 0 && from === count - 1) slide = count;
    if (direction === 'backward' && real === count - 1 && from === 0) scrollTo(count, false);
    target.current = slide;
    scrollTo(slide, true);
    settleLater(SETTLE_MS);
  }, [count, select, width, clearTimer, reduceMotion, scrollTo, settleLater]);

  useEffect(() => {
    if (!rotating) return undefined;
    const tick = setTimeout(() => goTo(nextIndex(current.current, count), 'forward'), ROTATE_MS);
    return () => clearTimeout(tick);
  }, [rotating, selected, count, goTo]);

  useEffect(() => {
    if (width <= 0) return;
    target.current = null;
    scrollTo(current.current, false);
  }, [width, scrollTo]);

  useEffect(() => clearTimer, [clearTimer]);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(Math.round(event.nativeEvent.layout.width));
  }, []);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.x;
    if (target.current === null && !draggingNow.current) settleLater(SCROLL_IDLE_MS);
  }, [settleLater]);
  const onScrollBeginDrag = useCallback(() => {
    draggingNow.current = true;
    target.current = null;
    clearTimer();
    setDragging(true);
  }, [clearTimer]);
  const onScrollEndDrag = useCallback(() => {
    draggingNow.current = false;
    setDragging(false);
    settleLater(SCROLL_IDLE_MS);
  }, [settleLater]);
  const onMomentumScrollEnd = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.x;
    if (!draggingNow.current) settle();
  }, [settle]);

  if (count === 0) return null;

  const renderSlide = (hero: CatalogHeroItem, slide: number, slideWidth: number | null) => (
    <HeroSlide
      key={`${hero.key}:${slide}`}
      hero={hero}
      position={slideIndex(slide, count) + 1}
      count={count}
      width={slideWidth}
      windowClass={windowClass}
      selected={slide === selected}
      near={nearSlide(slide, selected, count)}
      details={details[slideIndex(slide, count)] ?? null}
      onOpen={onOpen}
      onPlayTrailer={onPlayTrailer}
    />
  );

  const hold = {
    onFocus: () => setFocusWithin(true),
    onBlur: () => setFocusWithin(false),
    onPointerEnter: () => setHovered(true),
    onPointerLeave: () => setHovered(false),
  };

  return (
    <View role="region" aria-label={HOME_COPY.hero} {...hold} style={[gutter, {gap: theme.space.md}]}>
      <View aria-live={rotating ? 'off' : 'polite'} onLayout={onLayout}>
        {width <= 0 || count === 1 ? renderSlide(heroes[selected], selected, null) : (
          <ScrollView
            ref={scroller}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            decelerationRate="fast"
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollEnd={onMomentumScrollEnd}
          >
            {slides.map((hero, slide) => renderSlide(hero, slide, width))}
          </ScrollView>
        )}
      </View>
      {count > 1 ? (
        <HeroControls
          heroes={heroes}
          index={selected}
          paused={paused}
          canRotate={!reduceMotion}
          onPrevious={() => goTo(previousIndex(selected, count), 'backward')}
          onNext={() => goTo(nextIndex(selected, count), 'forward')}
          onSelect={(position) => goTo(position, position > selected ? 'forward' : 'backward')}
          onTogglePause={() => setPaused((value) => !value)}
        />
      ) : null}
    </View>
  );
}
