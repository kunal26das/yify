const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, render} = require('../../../core/ui/testing/kit.cjs');

function setup(params) {
  const kit = createKit({web: true});
  const route = {params, writes: [], focus: 0};
  const navigation = {
    setParams(update) {
      route.writes.push(update);
    },
  };
  const router = {replace: () => assert.fail('a canonical URL must not push or replace a route'), push: () => assert.fail('no push')};
  const mod = kit.load('src/features/title/components/CanonicalMovieUrl.tsx', {
    'expo-router': {
      useLocalSearchParams: () => route.params,
      useNavigation: () => navigation,
      useRouter: () => router,
      useFocusEffect: (effect) => React.useEffect(() => {
        route.focus += 1;
        return effect();
      }, [effect]),
      get router() {
        throw new Error('the global router must not be used');
      },
    },
  });
  return {route, mod};
}

test('the canonical segment is the id and slug of the loaded movie, and nothing when the URL already has it', () => {
  const {mod} = setup({});
  assert.equal(mod.canonicalMovieSegment('movie:38698', 'the-matrix-resurrections', '38698'), '38698-the-matrix-resurrections');
  assert.equal(mod.canonicalMovieSegment('movie:38698', 'the-matrix-resurrections', '38698-matrix'), '38698-the-matrix-resurrections');
  assert.equal(mod.canonicalMovieSegment('movie:38698', 'the-matrix-resurrections', ['38698', 'x']), '38698-the-matrix-resurrections');
  assert.equal(mod.canonicalMovieSegment('movie:38698', 'the-matrix-resurrections', '38698-the-matrix-resurrections'), null);
  assert.equal(mod.canonicalMovieSegment('movie:38698', 'the-matrix-resurrections', undefined), '38698-the-matrix-resurrections');
  assert.equal(mod.canonicalMovieSegment('movie:38698', '', '38698'), null);
});

test('a non-canonical movie URL is replaced in place through the screen\'s own params, keeping the query and the route', () => {
  const {route, mod} = setup({id: '38698-matrix', ref: 'share'});
  const view = render(React.createElement(mod.CanonicalMovieUrl, {titleKey: 'movie:38698', slug: 'the-matrix-resurrections'}));
  assert.deepEqual(route.writes, [{id: '38698-the-matrix-resurrections'}]);
  route.params = {id: '38698-the-matrix-resurrections', ref: 'share'};
  view.update(React.createElement(mod.CanonicalMovieUrl, {titleKey: 'movie:38698', slug: 'the-matrix-resurrections'}));
  assert.deepEqual(route.writes, [{id: '38698-the-matrix-resurrections'}]);
  assert.equal(view.root.children.length, 0);
});

test('a canonical movie URL is left alone', () => {
  const {route, mod} = setup({id: '38698-the-matrix-resurrections'});
  render(React.createElement(mod.CanonicalMovieUrl, {titleKey: 'movie:38698', slug: 'the-matrix-resurrections'}));
  assert.deepEqual(route.writes, []);
  assert.equal(route.focus, 1);
});
