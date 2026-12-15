import {useEffect, useRef} from 'react';
import type {TextInputInstance, ViewProps} from 'react-native';

export interface SlashEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  target: unknown;
}

interface KeyboardLike {
  key?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  nativeEvent?: {key?: string; isComposing?: boolean};
  preventDefault?: () => void;
}

const RESULTS = '[data-search-results]';
const FILTERS = '[data-search-filters]';
const FOCUSABLE = '[data-focusable]';
const DIALOG = '[aria-modal="true"]';
const EDITABLE_TAGS: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function rendered(element: Element): boolean {
  return element.getClientRects().length > 0;
}

export function focusFirstResult(): boolean {
  if (typeof document === 'undefined') return false;
  for (const region of Array.from(document.querySelectorAll(RESULTS))) {
    if (!rendered(region)) continue;
    for (const candidate of Array.from(region.querySelectorAll<HTMLElement>(FOCUSABLE))) {
      if (candidate.closest(FILTERS) !== null || candidate.getAttribute('aria-disabled') === 'true' || !rendered(candidate)) continue;
      candidate.focus();
      return true;
    }
  }
  return false;
}

function isPlainArrowDown(event: KeyboardLike): boolean {
  if ((event.key ?? event.nativeEvent?.key) !== 'ArrowDown') return false;
  if (event.altKey === true || event.ctrlKey === true || event.metaKey === true || event.shiftKey === true) return false;
  return event.nativeEvent?.isComposing !== true;
}

export function resultKeyHandlers(): Pick<ViewProps, 'onKeyDownCapture'> {
  const onKeyDownCapture = (event: unknown) => {
    const keyboard = event as KeyboardLike;
    if (!isPlainArrowDown(keyboard)) return;
    if (focusFirstResult()) keyboard.preventDefault?.();
  };
  return {onKeyDownCapture} as Pick<ViewProps, 'onKeyDownCapture'>;
}

export function isEditableTarget(target: unknown): boolean {
  const element = target as {tagName?: unknown; isContentEditable?: unknown} | null;
  if (element === null || typeof element !== 'object') return false;
  return element.isContentEditable === true || EDITABLE_TAGS.has(String(element.tagName ?? '').toUpperCase());
}

export function shouldHandleSlash(event: SlashEvent, dialogOpen: boolean): boolean {
  if (event.key !== '/' || event.defaultPrevented) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return !dialogOpen && !isEditableTarget(event.target);
}

export function useSlashShortcut(onSlash: () => void): void {
  const latest = useRef(onSlash);
  useEffect(() => {
    latest.current = onSlash;
  });
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const listener = (event: KeyboardEvent) => {
      if (!shouldHandleSlash(event, document.querySelector(DIALOG) !== null)) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}

export function focusSearchInput(input: TextInputInstance | null, selectText: boolean): void {
  if (input === null) return;
  input.focus();
  if (selectText) (input as unknown as {select?: () => void}).select?.();
}
