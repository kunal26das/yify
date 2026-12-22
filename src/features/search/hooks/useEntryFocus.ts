import {useFocusEffect, useNavigation} from 'expo-router';
import {useCallback, useEffect, useRef} from 'react';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {takeSearchFocusRequest} from '../headerQuery';
import type {TabsState} from '../searchFocus';
import {enteredFromAnotherTab, shouldFocusOnEntry} from '../searchFocus';

interface TabNavigation {
  isFocused(): boolean;
  getState(): TabsState | undefined;
  addListener(event: 'tabPress', listener: () => void): () => void;
}

interface ScreenNavigation {
  getParent(): TabNavigation | undefined;
}

export function useEntryFocus(windowClass: WindowClass | null, start: boolean, focus: () => void): void {
  const navigation = useNavigation<ScreenNavigation>();
  const tabPressed = useRef(false);
  const focusedBefore = useRef(false);

  useEffect(() => {
    const tabs = navigation.getParent();
    if (tabs === undefined) return undefined;
    return tabs.addListener('tabPress', () => {
      if (!tabs.isFocused()) tabPressed.current = true;
    });
  }, [navigation]);

  useFocusEffect(useCallback(() => {
    const firstEntry = !focusedBefore.current;
    focusedBefore.current = true;
    const pressed = tabPressed.current;
    tabPressed.current = false;
    const firstEntryInApp = firstEntry && start && enteredFromAnotherTab(navigation.getParent()?.getState());
    if (shouldFocusOnEntry({requested: takeSearchFocusRequest(), tabPressed: pressed, firstEntryInApp, windowClass})) focus();
  }, [navigation, windowClass, start, focus]));
}
