const React = require('react');

function flatten(style) {
  return Object.assign({}, ...[style].flat(Infinity).filter((entry) => entry && typeof entry === 'object'));
}

function isHandle(style) {
  return Boolean(style && style.viewDescriptors instanceof Set);
}

function createReanimatedWebMock({dom = false} = {}) {
  const mappers = new Set();
  const views = new Set();
  const flush = () => {
    for (const run of [...mappers]) run();
  };

  function sharedValue(initial) {
    let value = initial;
    const write = (next) => {
      value = typeof next === 'function' ? next(value) : next;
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

  function useAnimatedStyle(updater) {
    const ref = React.useRef(null);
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

  function AnimatedView(props) {
    const record = React.useRef(null);
    if (record.current === null) {
      const written = {};
      record.current = {
        frozen: new Map(),
        previous: null,
        rendered: {},
        written,
        props,
        write: (updates) => Object.assign(written, updates),
        effective: () => ({...record.current.rendered, ...written}),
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
    createAnimatedComponent: (component) => component,
  };

  return {
    module: {
      __esModule: true,
      default: Animated,
      ...Animated,
      useSharedValue: (initial) => React.useState(() => sharedValue(initial))[0],
      useAnimatedStyle,
      useReducedMotion: () => false,
      withTiming: (value) => value,
      Easing: {bezier: () => (t) => t},
    },
    view: (testID) => [...views].find((view) => view.props.testID === testID),
  };
}

module.exports = {createReanimatedWebMock};
