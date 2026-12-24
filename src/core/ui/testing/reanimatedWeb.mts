import React from 'react';
import type {ReactNode} from 'react';

type Style = Record<string, unknown>;

interface StyleHandle {
  viewDescriptors: Set<ViewRecord>;
  initial: {value: Style; updater: () => Style};
  latest: {current: (() => void) | null};
}

interface AnimatedViewProps {
  style?: unknown;
  testID?: string;
  children?: ReactNode;
  [prop: string]: unknown;
}

interface ViewRecord {
  frozen: Map<StyleHandle, Style>;
  previous: Style | null;
  rendered: Style;
  written: Style;
  props: AnimatedViewProps;
  write: (updates: Style) => Style;
  effective: () => Style;
}

interface SharedValue<Value> {
  get: () => Value;
  set: (next: Value | ((current: Value) => Value)) => void;
  value: Value;
}

function flatten(style: unknown): Style {
  return Object.assign({}, ...[style].flat(Infinity).filter((entry) => entry && typeof entry === 'object'));
}

function isHandle(style: unknown): style is StyleHandle {
  return Boolean(style && (style as Partial<StyleHandle>).viewDescriptors instanceof Set);
}

export function createReanimatedWebMock({dom = false}: {dom?: boolean} = {}) {
  const mappers = new Set<() => void>();
  const views = new Set<ViewRecord>();
  const flush = () => {
    for (const run of [...mappers]) run();
  };

  function sharedValue<Value>(initial: Value): SharedValue<Value> {
    let value = initial;
    const write = (next: Value | ((current: Value) => Value)) => {
      value = typeof next === 'function' ? (next as (current: Value) => Value)(value) : next;
      flush();
    };
    return {
      get: () => value,
      set: write,
      get value() {
        return value;
      },
      set value(next) {
        write(next);
      },
    };
  }

  function useAnimatedStyle(updater: () => Style): StyleHandle {
    const ref = React.useRef<StyleHandle | null>(null);
    if (ref.current === null) ref.current = {viewDescriptors: new Set(), initial: {value: updater(), updater}, latest: {current: null}};
    const handle = ref.current;
    React.useEffect(() => {
      const run = () => {
        for (const view of handle.viewDescriptors) view.write(updater());
      };
      handle.latest.current = run;
      mappers.add(run);
      run();
      return () => {
        mappers.delete(run);
      };
    });
    return handle;
  }

  function AnimatedView(props: AnimatedViewProps) {
    const record = React.useRef<ViewRecord | null>(null);
    if (record.current === null) {
      const written: Style = {};
      record.current = {
        frozen: new Map(),
        previous: null,
        rendered: {},
        written,
        props,
        write: (updates) => Object.assign(written, updates),
        effective: () => ({...(record.current as ViewRecord).rendered, ...written}),
      };
    }
    const view = record.current;
    const entries = [props.style].flat(Infinity);
    for (const entry of entries) {
      if (isHandle(entry) && !view.frozen.has(entry)) view.frozen.set(entry, {...entry.initial.value, ...entry.initial.updater()});
    }
    const style = entries.map((entry) => (isHandle(entry) ? view.frozen.get(entry) : entry));
    view.props = props;
    React.useLayoutEffect(() => {
      const next = flatten(style);
      for (const key of Object.keys(next)) {
        if (view.previous && JSON.stringify(view.previous[key]) !== JSON.stringify(next[key])) delete view.written[key];
      }
      view.previous = next;
      view.rendered = next;
    });
    React.useLayoutEffect(() => {
      const handles = [...view.frozen.keys()];
      views.add(view);
      for (const handle of handles) {
        handle.viewDescriptors.add(view);
        if (handle.latest.current) handle.latest.current();
      }
      return () => {
        views.delete(view);
        for (const handle of handles) handle.viewDescriptors.delete(view);
      };
    }, [view]);
    if (dom) return React.createElement('div', props.testID ? {'data-testid': props.testID} : null, props.children);
    return React.createElement('Animated.View', {...props, style}, props.children);
  }

  const Animated = {
    View: AnimatedView,
    ScrollView: 'Animated.ScrollView',
    Text: 'Animated.Text',
    createAnimatedComponent: <Component,>(component: Component) => component,
  };

  return {
    module: {
      __esModule: true,
      default: Animated,
      ...Animated,
      useSharedValue: <Value,>(initial: Value) => React.useState(() => sharedValue(initial))[0],
      useAnimatedStyle,
      useReducedMotion: () => false,
      withTiming: <Value,>(value: Value) => value,
      Easing: {bezier: () => (t: number) => t},
    },
    view: (testID: string) => [...views].find((view) => view.props.testID === testID),
  };
}
