import {useCallback, useRef, useState} from 'react';
import type {ScrollWindow} from '../lazySections';
import {sectionsInReach} from '../lazySections';

export interface LazySections {
  mounted: ReadonlySet<string>;
  onViewport(height: number): void;
  onOffset(offset: number): void;
  onSectionTop(id: string, top: number): void;
}

const NONE: ReadonlySet<string> = new Set();

export function useLazySections(): LazySections {
  const tops = useRef(new Map<string, number>());
  const scroll = useRef<ScrollWindow>({offset: 0, viewport: 0});
  const [mounted, setMounted] = useState<ReadonlySet<string>>(NONE);
  const refresh = useCallback(() => {
    setMounted((current) => sectionsInReach(tops.current, scroll.current, current));
  }, []);
  const onViewport = useCallback((height: number) => {
    scroll.current = {...scroll.current, viewport: height};
    refresh();
  }, [refresh]);
  const onOffset = useCallback((offset: number) => {
    scroll.current = {...scroll.current, offset};
    refresh();
  }, [refresh]);
  const onSectionTop = useCallback((id: string, top: number) => {
    tops.current.set(id, top);
    refresh();
  }, [refresh]);
  return {mounted, onViewport, onOffset, onSectionTop};
}
