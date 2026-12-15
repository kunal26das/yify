import {useEffect} from 'react';
import {useHydrated} from './layout/useWindowClass';
import type {ColorScheme} from './theme/tokens';
import {tokens} from './theme/tokens';

export function applySystemBars(scheme: ColorScheme): void {
  const color = tokens.colors[scheme].surface;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
  }
}

export function useSystemBars(scheme: ColorScheme): void {
  const hydrated = useHydrated();
  useEffect(() => {
    if (hydrated) applySystemBars(scheme);
  }, [hydrated, scheme]);
}
