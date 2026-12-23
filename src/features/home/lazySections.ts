export const NEAR_SCREENS = 1;
export const EAGER_SECTIONS = 3;

export interface ScrollWindow {
  offset: number;
  viewport: number;
}

export interface SectionBox {
  top: number;
  bottom: number;
}

export function sectionBoxes(order: readonly string[], heights: ReadonlyMap<string, number>, lead: number): ReadonlyMap<string, SectionBox> {
  const boxes = new Map<string, SectionBox>();
  let top = lead;
  for (const id of order) {
    const height = heights.get(id);
    if (height === undefined) break;
    boxes.set(id, {top, bottom: top + height});
    top += height;
  }
  return boxes;
}

export function sectionsInReach(boxes: ReadonlyMap<string, SectionBox>, scroll: ScrollWindow, mounted: ReadonlySet<string>): ReadonlySet<string> {
  if (scroll.viewport <= 0) return mounted;
  const reach = scroll.offset + scroll.viewport * (1 + NEAR_SCREENS);
  let next: Set<string> | null = null;
  for (const [id, box] of boxes) {
    if (box.top > reach || mounted.has(id)) continue;
    next ??= new Set(mounted);
    next.add(id);
  }
  return next ?? mounted;
}

export function onScreen(box: SectionBox | undefined, offset: number): boolean {
  return box === undefined || offset < box.bottom;
}

export function isSectionMounted(id: string, index: number, mounted: ReadonlySet<string>): boolean {
  return index < EAGER_SECTIONS || mounted.has(id);
}
