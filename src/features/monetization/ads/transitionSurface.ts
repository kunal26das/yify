import type {Store} from '@/core/store/createStore';
import {createStore} from '@/core/store/createStore';

export interface TransitionSurfaceState {
  visible: boolean;
  title: string;
  posterPath: string | null;
}

const HIDDEN: TransitionSurfaceState = {visible: false, title: '', posterPath: null};

export const transitionSurface: Store<TransitionSurfaceState> = createStore<TransitionSurfaceState>({load: () => HIDDEN, serverState: HIDDEN});

export function showTransitionSurface(surface: {title: string; posterPath: string | null}): void {
  transitionSurface.set(() => ({visible: true, title: surface.title, posterPath: surface.posterPath}));
}

export function hideTransitionSurface(): void {
  transitionSurface.set((state) => (state.visible ? {...state, visible: false} : state));
}

export function transitionLabel(title: string): string {
  return `Opening ${title}`;
}
