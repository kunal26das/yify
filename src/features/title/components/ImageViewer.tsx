import type {JSX} from 'react';
import {useRef, useState} from 'react';
import type {NativeScrollEvent, NativeSyntheticEvent} from 'react-native';
import {FlatList, StyleSheet, useWindowDimensions, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Artwork, ARTWORK_ASPECT} from '@/core/ui/components/Artwork';
import {Sheet} from '@/core/ui/components/Sheet';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useArrowKeys} from '../platform/useArrowKeys';
import type {TitleImage} from '../titleModel';

export interface ImageViewerProps {
  open: boolean;
  onClose: () => void;
  images: readonly TitleImage[];
  initialIndex: number;
  title: string;
}

export const LARGE_IMAGE_FROM = 840;

export function imageAlt(position: number, total: number, title: string): string {
  return `Image ${position} of ${total} from ${title}`;
}

export function counterLabel(index: number, total: number): string {
  return `${index + 1} of ${total}`;
}

export function clampIndex(index: number, total: number): number {
  return Math.min(Math.max(0, index), Math.max(0, total - 1));
}

export function fittedWidth(kind: TitleImage['kind'], width: number, height: number): number {
  return Math.floor(Math.max(1, Math.min(width, height * ARTWORK_ASPECT[kind])));
}

export function ImageViewer({open, onClose, images, initialIndex, title}: ImageViewerProps): JSX.Element {
  const theme = useTheme();
  const viewport = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const total = images.length;
  const [index, setIndex] = useState(() => clampIndex(initialIndex, total));
  const [previousOpen, setPreviousOpen] = useState(open);
  const list = useRef<FlatList<TitleImage>>(null);
  const pageWidth = Math.max(1, viewport.width - insets.left - insets.right);
  const pageHeight = Math.max(1, viewport.height - insets.top - insets.bottom - theme.layout.topAppBarHeight);
  const current = clampIndex(index, total);

  if (previousOpen !== open) {
    setPreviousOpen(open);
    if (open) setIndex(clampIndex(initialIndex, total));
  }

  const go = (direction: -1 | 1) => {
    const next = clampIndex(current + direction, total);
    if (next === current) return;
    setIndex(next);
    list.current?.scrollToIndex({index: next, animated: true});
  };
  useArrowKeys(open, go);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(clampIndex(Math.round(event.nativeEvent.contentOffset.x / pageWidth), total));
  };

  return (
    <Sheet open={open} onClose={onClose} title={total > 0 ? counterLabel(current, total) : title} presentation="fullscreen">
      {open && total > 0 ? (
        <View style={styles.stage}>
          <VisuallyHidden live="polite">{imageAlt(current + 1, total, title)}</VisuallyHidden>
          <FlatList
            ref={list}
            horizontal
            pagingEnabled
            data={images}
            initialScrollIndex={current}
            getItemLayout={(_, position) => ({length: pageWidth, offset: pageWidth * position, index: position})}
            keyExtractor={(image, position) => `${position}:${image.path}`}
            onScroll={onScroll}
            scrollEventThrottle={32}
            showsHorizontalScrollIndicator={false}
            renderItem={({item, index: position}) => (
              <View style={[styles.page, {width: pageWidth}]}>
                <Artwork
                  kind={item.kind}
                  path={item.path}
                  size={pageWidth >= LARGE_IMAGE_FROM ? 'w1280' : 'w780'}
                  width={fittedWidth(item.kind, pageWidth, pageHeight)}
                  alt={imageAlt(position + 1, total, title)}
                  fit="contain"
                  rounded="none"
                />
              </View>
            )}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stage: {flexGrow: 1, justifyContent: 'center'},
  page: {justifyContent: 'center', alignItems: 'center'},
});
