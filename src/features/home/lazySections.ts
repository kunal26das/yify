export const NEAR_SCREENS = 1;
export const EAGER_SECTIONS = 3;

export interface ScrollWindow {
  offset: number;
  viewport: number;
}

export function sectionsInReach(tops: ReadonlyMap<string, number>, scroll: ScrollWindow, mounted: ReadonlySet<string>): ReadonlySet<string> {
  if (scroll.viewport <= 0) return mounted;
  const reach = scroll.offset + scroll.viewport * (1 + NEAR_SCREENS);
  let next: Set<string> | null = null;
  for (const [id, top] of tops) {
    if (top > reach || mounted.has(id)) continue;
    next ??= new Set(mounted);
    next.add(id);
  }
  return next ?? mounted;
}

export function isSectionMounted(id: string, index: number, mounted: ReadonlySet<string>): boolean {
  return index < EAGER_SECTIONS || mounted.has(id);
}
