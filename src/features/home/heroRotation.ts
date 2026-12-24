export const ROTATE_MS = 6500;
export const SETTLE_MS = 520;
export const SCROLL_IDLE_MS = 140;

export interface RotationState {
  count: number;
  visible: boolean;
  focused: boolean;
  foreground: boolean;
  playerOpen: boolean;
  reducedMotion: boolean;
  paused: boolean;
  holding: boolean;
}

export function heroRotates(state: RotationState): boolean {
  return state.count > 1 && state.visible && state.focused && state.foreground && !state.playerOpen && !state.reducedMotion && !state.paused && !state.holding;
}

export function nextIndex(index: number, count: number): number {
  return count === 0 ? 0 : (index + 1) % count;
}

export function previousIndex(index: number, count: number): number {
  return count === 0 ? 0 : (index + count - 1) % count;
}

export function loopedSlides<T>(items: readonly T[]): readonly T[] {
  return items.length > 1 ? [...items, items[0]] : items;
}

export function slideIndex(slide: number, count: number): number {
  if (count <= 1) return 0;
  return slide >= count ? 0 : Math.max(0, slide);
}

export function slideAt(offset: number, page: number, count: number): number {
  if (page <= 0) return 0;
  return Math.max(0, Math.min(Math.round(offset / page), count > 1 ? count : count - 1));
}

export function nearSlide(slide: number, index: number, count: number): boolean {
  if (Math.abs(slide - index) <= 1) return true;
  return count > 1 && slide === count && (index === 0 || index === count - 1);
}
