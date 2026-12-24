import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Mocks} from '../../../../tests/helpers/loadTs.mts';
import type {RenderResult} from '../../../../tests/helpers/render.mts';
import {React, createKit, hosts, render} from '../../../core/ui/testing/kit.mts';
import type {Kit} from '../../../core/ui/testing/kit.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';

type RouteName = 'movie' | 'show';

interface RouteOptions {
  params: () => Record<string, string>;
  hydration?: Mocks;
}

function screen(name: string) {
  return function Screen(props: {titleKey?: string}) {
    return React.createElement('p', {'data-screen': name}, props.titleKey ?? name);
  };
}

function shown(view: RenderResult): string[] {
  return hosts(view.root, 'p').map((node) => `${node.props['data-screen']} ${node.props.children}`);
}

function loadRoutes(kit: Kit, {params, hydration = {}}: RouteOptions) {
  const overrides = {
    ...hydration,
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: params},
    '../components/PageStates': {TitleTemplatePage: screen('template'), MovieNotFoundPage: screen('movie-not-found'), ShowNotFoundPage: screen('show-not-found')},
    './TitleScreen': {MovieScreen: screen('movie'), ShowScreen: screen('show')},
  };
  return {
    movie: kit.load<typeof import('@/features/title/screens/MovieRoute')>('src/features/title/screens/MovieRoute.tsx', overrides).MovieRoute,
    show: kit.load<typeof import('@/features/title/screens/ShowRoute')>('src/features/title/screens/ShowRoute.tsx', overrides).ShowRoute,
  };
}

const ROUTES: [RouteName, string, string][] = [
  ['movie', '38698-the-matrix-resurrections', 'movie:38698'],
  ['movie', 'abc', 'movie-not-found'],
  ['show', '910001', 'tv:910001'],
  ['show', 'abc', 'show-not-found'],
];

test('the movie and show routes hydrate the template the export rendered for the literal [id], then render the screen for the URL', async () => {
  for (const [route, id, expected] of ROUTES) {
    const kit = createKit({web: true});
    const view = await assertHydrates({
      render: (side) => React.createElement(loadRoutes(kit, {params: () => ({id: side === 'server' ? '[id]' : id})})[route]),
    });
    try {
      assert.equal(view.serverHtml, '<p data-screen="template">template</p>', `${route} ${id}`);
      assert.equal(view.hydrationHtml, view.serverHtml, `${route} ${id}`);
      const name = expected.includes(':') ? route : expected;
      assert.equal(view.html(), `<p data-screen="${name}">${expected}</p>`, `${route} ${id}`);
    } finally {
      view.unmount();
    }
  }
});

test('a route that mounts after hydration, as in client navigation or on native, renders its screen on the first render', () => {
  for (const [route, id, expected] of ROUTES) {
    const kit = createKit({web: true});
    const seen: string[] = [];
    const routes = loadRoutes(kit, {params: () => {
      seen.push(id);
      return {id};
    }});
    const view = render(React.createElement(routes[route]));
    const name = expected.includes(':') ? route : expected;
    assert.deepEqual(shown(view), [`${name} ${expected}`], `${route} ${id}`);
    assert.equal(seen.length, 1, `${route} ${id}`);
  }
});

test('before hydration the routes never parse the params, so the literal [id] of the export-time render reaches no screen', () => {
  for (const route of ['movie', 'show'] as const) {
    const kit = createKit({web: true});
    const routes = loadRoutes(kit, {params: () => ({id: '[id]'}), hydration: {'@/core/ui/layout/useWindowClass': {useHydrated: () => false}}});
    const view = render(React.createElement(routes[route]));
    assert.deepEqual(shown(view), ['template template'], route);
  }
});
