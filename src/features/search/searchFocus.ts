import type {WindowClass} from '@/core/ui/layout/windowClass';

export interface TabsState {
  index: number;
  routes: readonly {state?: unknown}[];
}

export interface EntryFocusInput {
  requested: boolean;
  tabPressed: boolean;
  firstEntryInApp: boolean;
  windowClass: WindowClass | null;
}

export function enteredFromAnotherTab(tabs: TabsState | undefined): boolean {
  if (tabs === undefined) return false;
  return tabs.routes.some((route, index) => index !== tabs.index && route.state !== undefined);
}

export function shouldFocusOnEntry({requested, tabPressed, firstEntryInApp, windowClass}: EntryFocusInput): boolean {
  if (requested) return true;
  if (windowClass !== 'compact' && windowClass !== 'medium') return false;
  return tabPressed || firstEntryInApp;
}
