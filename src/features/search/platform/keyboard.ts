import type {TextInputInstance, ViewProps} from 'react-native';

export function resultKeyHandlers(): Pick<ViewProps, 'onKeyDown'> {
  return {};
}

export function useSlashShortcut(onSlash: () => void): void {
  return;
}

export function focusSearchInput(input: TextInputInstance | null, selectText: boolean): void {
  input?.focus();
}

export function focusFirstResult(): boolean {
  return false;
}
