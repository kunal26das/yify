import {useCallback, useRef, useState} from 'react';
import type {ScrollWindow} from '../lazySections';
import {onScreen, sectionBoxes, sectionsInReach} from '../lazySections';

export interface LazySections {
  mounted: ReadonlySet<string>;
  heroVisible: boolean;
  setOrder(order: readonly string[]): void;
  onViewport(height: number): void;
  onOffset(offset: number): void;
  onLeadHeight(height: number): void;
  onSectionHeight(id: string, height: number): void;
}

const NONE: ReadonlySet<string> = new Set();
const HERO = 'hero';

export function useLazySections(): LazySections {
  const heights = useRef(new Map<string, number>());
  const order = useRef<readonly string[]>([]);
  const lead = useRef(0);
  const scroll = useRef<ScrollWindow>({offset: 0, viewport: 0});
  const [mounted, setMounted] = useState<ReadonlySet<string>>(NONE);
  const [heroVisible, setHeroVisible] = useState(true);
  const refresh = useCallback(() => {
    const boxes = sectionBoxes(order.current, heights.current, lead.current);
    setMounted((current) => sectionsInReach(boxes, scroll.current, current));
    setHeroVisible(onScreen(boxes.get(HERO), scroll.current.offset));
  }, []);
  const setOrder = useCallback((next: readonly string[]) => {
    if (next.length === order.current.length && next.every((id, index) => id === order.current[index])) return;
    order.current = next;
    refresh();
  }, [refresh]);
  const onViewport = useCallback((height: number) => {
    scroll.current = {...scroll.current, viewport: height};
    refresh();
  }, [refresh]);
  const onOffset = useCallback((offset: number) => {
    scroll.current = {...scroll.current, offset};
    refresh();
  }, [refresh]);
  const onLeadHeight = useCallback((height: number) => {
    lead.current = height;
    refresh();
  }, [refresh]);
  const onSectionHeight = useCallback((id: string, height: number) => {
    heights.current.set(id, height);
    refresh();
  }, [refresh]);
  return {mounted, heroVisible, setOrder, onViewport, onOffset, onLeadHeight, onSectionHeight};
}
