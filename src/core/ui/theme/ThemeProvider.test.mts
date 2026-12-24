import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ThemeProviderProps} from '@/core/ui/theme/ThemeProvider';
import type {AccentName, ThemePreference} from '@/core/ui/theme/tokens';
import type {Theme} from '@/core/ui/theme/useTheme';
import {React, act, createKit, render} from '../testing/kit.mts';
import type {Kit} from '../testing/kit.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';

type ChildrenAsArgument<Module, Name extends keyof Module> = Omit<Module, Name> & {[Key in Name]: Module[Key] extends (props: infer Props) => infer Rendered ? (props: Omit<Props, 'children'>) => Rendered : never};

interface StoredTheme {
  theme: ThemePreference;
  accent: AccentName;
}

interface HydrateThemeOptions {
  stored: StoredTheme;
  theme: string;
  accent: string;
  themeColor: string;
  colorScheme?: string;
}

const scope = globalThis as {document?: unknown; window?: unknown};

const SERVER_PREFERENCES: StoredTheme = {theme: 'dark', accent: 'default'};
const LIGHT_SURFACE = '#F5F6F9';
const DARK_SURFACE = '#0B0D13';

function probe(kit: Kit, file: string, props: Omit<ThemeProviderProps, 'children'>) {
  const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  const {ThemeProvider} = kit.load<ChildrenAsArgument<typeof import('@/core/ui/theme/ThemeProvider'), 'ThemeProvider'>>(file, {'./useTheme': themeModule});
  const {useTheme} = themeModule;
  let theme: Theme | undefined;
  function Probe() {
    theme = useTheme();
    return null;
  }
  const view = render(React.createElement(ThemeProvider, props, React.createElement(Probe)));
  return {view, read: () => theme!, ThemeProvider, Probe};
}

test('Android resolves the stored preference and accent into hex colour roles', () => {
  const kit = createKit();
  const dark = probe(kit, 'src/core/ui/theme/ThemeProvider.tsx', {preference: 'dark', accent: 'default'});
  assert.equal(dark.read().scheme, 'dark');
  assert.equal(dark.read().colors.surface, '#0B0D13');
  assert.equal(dark.read().colors.primary, '#C8F03C');
  assert.equal(dark.read().type.titleLarge.fontFamily, 'Archivo_800ExtraBold');
  const light = probe(kit, 'src/core/ui/theme/ThemeProvider.tsx', {preference: 'light', accent: 'accent2'});
  assert.equal(light.read().colors.surface, '#F5F6F9');
  assert.equal(light.read().colors.primary, '#0F131A');
  assert.equal(light.read().colors.primaryContainer, '#E29AFF');
});

test('system bar content contrasts with the surface: light buttons and icons on dark, dark on light', () => {
  const kit = createKit();
  probe(kit, 'src/core/ui/theme/ThemeProvider.tsx', {preference: 'dark', accent: 'default'});
  assert.deepEqual(kit.navigationBar.setStyle.calls, [['light']]);
  assert.deepEqual(kit.statusBar.setStatusBarStyle.calls, [['light']]);
  assert.deepEqual(kit.systemUi.setBackgroundColorAsync.calls, [['#0B0D13']]);
  probe(kit, 'src/core/ui/theme/ThemeProvider.tsx', {preference: 'light', accent: 'default'});
  assert.deepEqual(kit.navigationBar.setStyle.calls.at(-1), ['dark']);
  assert.deepEqual(kit.statusBar.setStatusBarStyle.calls.at(-1), ['dark']);
  assert.deepEqual(kit.systemUi.setBackgroundColorAsync.calls.at(-1), ['#F5F6F9']);
});

test('system follows the device scheme and defaults to dark when it is unknown', () => {
  const kit = createKit();
  kit.rn.setColorScheme('light');
  const system = probe(kit, 'src/core/ui/theme/ThemeProvider.tsx', {preference: 'system', accent: 'default'});
  assert.equal(system.read().scheme, 'light');
  act(() => kit.rn.setColorScheme('dark'));
  assert.equal(system.read().scheme, 'dark');
  act(() => kit.rn.setColorScheme(null));
  assert.equal(system.read().scheme, 'dark');
});

test('useTheme without a provider is the dark default theme', () => {
  const kit = createKit();
  const {useTheme} = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  let theme: Theme | undefined;
  function Probe() {
    theme = useTheme();
    return null;
  }
  render(React.createElement(Probe));
  assert.equal(theme!.scheme, 'dark');
  assert.equal(theme!.accent, 'default');
});

test('web colours are CSS variables and the provider stamps the theme and accent on the document', () => {
  const kit = createKit({web: true});
  const dataset: Record<string, string | undefined> = {};
  const metas = [{getAttribute: () => dataset.meta ?? null, setAttribute: (name: string, value: string) => (dataset.meta = value)}];
  const previous = {document: scope.document, window: scope.window};
  scope.document = {documentElement: {dataset}, querySelectorAll: () => metas};
  scope.window = {matchMedia: () => ({matches: true, addEventListener: () => undefined, removeEventListener: () => undefined})};
  try {
    const systemBars = kit.load<typeof import('@/core/ui/systemBars.web')>('src/core/ui/systemBars.web.ts');
    const {view, read} = (() => {
      const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
      const {ThemeProvider} = kit.load<ChildrenAsArgument<typeof import('@/core/ui/theme/ThemeProvider.web'), 'ThemeProvider'>>('src/core/ui/theme/ThemeProvider.web.tsx', {'../systemBars': systemBars, './useTheme': themeModule});
      const {useTheme} = themeModule;
      let theme: Theme | undefined;
      function Probe() {
        theme = useTheme();
        return null;
      }
      return {view: render(React.createElement(ThemeProvider, {preference: 'system', accent: 'accent1'}, React.createElement(Probe))), read: () => theme!};
    })();
    assert.equal(read().colors.surface, 'var(--c-surface)');
    assert.equal(read().colors.focusRing, 'var(--c-focusRing)');
    assert.equal(read().scheme, 'light');
    assert.equal(dataset.theme, 'system');
    assert.equal(dataset.accent, 'accent1');
    assert.equal(dataset.meta, '#F5F6F9');
    view.unmount();
  } finally {
    scope.document = previous.document;
    scope.window = previous.window;
  }
});

function selectTheme(preferences: StoredTheme) {
  return preferences.theme;
}

function selectAccent(preferences: StoredTheme) {
  return preferences.accent;
}

function hydratedTheme(kit: Kit, stored: StoredTheme) {
  const systemBars = kit.load<typeof import('@/core/ui/systemBars.web')>('src/core/ui/systemBars.web.ts');
  const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  const {ThemeProvider} = kit.load<ChildrenAsArgument<typeof import('@/core/ui/theme/ThemeProvider.web'), 'ThemeProvider'>>('src/core/ui/theme/ThemeProvider.web.tsx', {'../systemBars': systemBars, './useTheme': themeModule});
  const {createStore, useStore} = kit.load<typeof import('@/core/store/createStore')>('src/core/store/createStore.ts');
  const store = createStore({load: () => stored, serverState: SERVER_PREFERENCES});
  function Scheme() {
    return React.createElement('p', {id: 'scheme'}, themeModule.useTheme().scheme);
  }
  function App() {
    const preference = useStore(store, selectTheme);
    const accent = useStore(store, selectAccent);
    return React.createElement(ThemeProvider, {preference, accent}, React.createElement(Scheme));
  }
  return {store, element: React.createElement(App)};
}

async function hydrateTheme({stored, theme, accent, themeColor, colorScheme = 'dark'}: HydrateThemeOptions) {
  const kit = createKit({web: true});
  let live: ReturnType<typeof hydratedTheme> | null = null;
  const view = await assertHydrates({
    colorScheme,
    htmlAttributes: {'data-theme': theme, 'data-accent': accent},
    head: `<meta name="theme-color" content="${themeColor}"/>`,
    render: () => {
      live = hydratedTheme(kit, stored);
      return live.element;
    },
  });
  const root = view.document.documentElement;
  const read = () => [root.dataset.theme, root.dataset.accent, view.document.querySelector('meta[name="theme-color"]')!.getAttribute('content')];
  return {view, store: live!.store, read};
}

test('web hydration leaves the theme the boot script applied untouched, and later changes write only what differs', async () => {
  const {view, store, read} = await hydrateTheme({stored: {theme: 'light', accent: 'accent1'}, theme: 'light', accent: 'accent1', themeColor: LIGHT_SURFACE});
  try {
    assert.equal(view.serverHtml, '<p id="scheme">dark</p>');
    assert.equal(view.html(), '<p id="scheme">light</p>');
    assert.deepEqual(view.mutations(), []);
    assert.deepEqual(read(), ['light', 'accent1', LIGHT_SURFACE]);
    await view.act(() => store.set((previous) => ({...previous, theme: 'dark'})));
    assert.deepEqual(view.mutations(), [{element: 'html', name: 'data-theme', value: 'dark'}, {element: 'meta', name: 'content', value: DARK_SURFACE}]);
    assert.deepEqual(read(), ['dark', 'accent1', DARK_SURFACE]);
  } finally {
    view.unmount();
  }
});

test('web hydration of a stale document writes the stored theme once, never the server defaults', async () => {
  const {view, read} = await hydrateTheme({stored: {theme: 'light', accent: 'accent1'}, theme: 'dark', accent: 'default', themeColor: DARK_SURFACE});
  try {
    assert.deepEqual(view.mutations(), [
      {element: 'html', name: 'data-theme', value: 'light'},
      {element: 'html', name: 'data-accent', value: 'accent1'},
      {element: 'meta', name: 'content', value: LIGHT_SURFACE},
    ]);
    assert.deepEqual(read(), ['light', 'accent1', LIGHT_SURFACE]);
  } finally {
    view.unmount();
  }
});

test('web hydration keeps a system theme that the boot script resolved from a light device', async () => {
  const {view, read} = await hydrateTheme({stored: {theme: 'system', accent: 'default'}, theme: 'system', accent: 'default', themeColor: LIGHT_SURFACE, colorScheme: 'light'});
  try {
    assert.equal(view.html(), '<p id="scheme">light</p>');
    assert.deepEqual(view.mutations(), []);
    assert.deepEqual(read(), ['system', 'default', LIGHT_SURFACE]);
  } finally {
    view.unmount();
  }
});
