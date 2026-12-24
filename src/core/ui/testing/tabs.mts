import type {NavigationChromeProps, YouBadge} from '@/core/ui/navigation/tabItems';
import {spy} from './kit.mts';

interface TabEvent {
  type: string;
  target?: string;
  canPreventDefault?: boolean;
}

export function tabProps(focusedIndex = 0, options: {prevent?: boolean; youBadge?: YouBadge} = {}) {
  const routes = ['(home)', '(search)', '(library)', '(you)'].map((name) => ({key: `${name}-key`, name, params: undefined}));
  const emitted: TabEvent[] = [];
  const emitter = {
    emit: spy((event: TabEvent) => {
      emitted.push(event);
      return {defaultPrevented: options.prevent === true};
    }),
  };
  return {
    emitted,
    props: {
      state: {index: focusedIndex, routes},
      descriptors: {},
      emitter: emitter as typeof emitter & NavigationChromeProps['emitter'],
      navigateToTab: spy(),
      insets: {top: 24, bottom: 16, left: 0, right: 0},
      youBadge: options.youBadge ?? 'none',
    },
  };
}
