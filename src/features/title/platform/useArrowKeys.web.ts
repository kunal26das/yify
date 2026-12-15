import {useEffect, useRef} from 'react';

export function useArrowKeys(active: boolean, onArrow: (direction: -1 | 1) => void): void {
  const handler = useRef(onArrow);

  useEffect(() => {
    handler.current = onArrow;
  }, [onArrow]);

  useEffect(() => {
    if (!active) return undefined;
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      handler.current(event.key === 'ArrowLeft' ? -1 : 1);
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [active]);
}
