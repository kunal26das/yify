const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, findByProp, hosts, render, spy, texts} = require('../testing/kit.cjs');
const {entry, title} = require('../testing/fixtures.cjs');

const MEDIA = [title(603, 'The Matrix', 1999), title(438631, 'Dune', 2021)].map((media) => ({kind: 'media', media}));

test('a rail is a region labelled by its H2 with list semantics and a named See all', () => {
  const kit = createKit({web: true});
  const {Rail} = kit.load('src/core/ui/components/Rail.tsx');
  const onOpen = spy();
  const view = render(React.createElement(Rail, {title: 'Trending', variant: 'ranked', items: MEDIA, status: 'ready', surface: 'home', onOpen, seeAll: {href: '/search?sort=popular'}}));
  const [region] = findByProp(view.root, 'role', 'region');
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(region.props['aria-labelledby'], heading.props.nativeID);
  assert.equal(heading.props['aria-level'], 2);
  assert.equal(hosts(view.root, 'FlatList')[0].props.role, 'list');
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 2);
  assert.equal(findByProp(view.root, 'aria-label', 'See all Trending').length, 1);
  assert.deepEqual(hosts(view.root, 'Text').filter((node) => node.props['aria-hidden'] === true).map((node) => node.props.children), ['1', '2']);
});

test('expanded web rails add scroll buttons named after the rail', () => {
  const kit = createKit({web: true});
  kit.rn.setWindowDimensions({width: 1280});
  const {Rail} = kit.load('src/core/ui/components/Rail.tsx');
  const view = render(React.createElement(Rail, {title: 'Popular', items: MEDIA, status: 'ready', surface: 'home'}));
  assert.equal(findByProp(view.root, 'aria-label', 'Scroll Popular back').length, 1);
  assert.equal(findByProp(view.root, 'aria-label', 'Scroll Popular forward').length, 1);
  const android = createKit();
  android.rn.setWindowDimensions({width: 1280});
  const {Rail: NativeRail} = android.load('src/core/ui/components/Rail.tsx');
  const native = render(React.createElement(NativeRail, {title: 'Popular', items: MEDIA, status: 'ready', surface: 'home'}));
  assert.equal(findByProp(native.root, 'aria-label', 'Scroll Popular back').length, 0);
});

test('loading shows six busy skeletons, errors an inline retry, and empty rails disappear', () => {
  const kit = createKit();
  const {Rail, RAIL_SKELETONS} = kit.load('src/core/ui/components/Rail.tsx');
  const loading = render(React.createElement(Rail, {title: 'Popular', items: [], status: 'loading', surface: 'home'}));
  assert.equal(findByProp(loading.root, 'aria-busy', true).length, 1);
  assert.ok(texts(loading.root).includes('Loading Popular'));
  assert.equal(RAIL_SKELETONS, 6);
  const onRetry = spy();
  const failed = render(React.createElement(Rail, {title: 'New episodes', items: [], status: 'error', surface: 'home', onRetry}));
  assert.ok(texts(failed.root).includes("Couldn't load New episodes."));
  assert.equal(findByProp(failed.root, 'role', 'alert').length, 1);
  const empty = render(React.createElement(Rail, {title: 'On your services', items: [], status: 'ready', surface: 'home'}));
  assert.equal(empty.root.children.length, 0);
  const explained = render(React.createElement(Rail, {title: 'On your services', items: [], status: 'ready', surface: 'home', emptyText: 'Add your services to see them here.'}));
  assert.ok(texts(explained.root).includes('Add your services to see them here.'));
});

test('cast cards show the name, role and photo with no link or button', () => {
  const kit = createKit({web: true});
  const {Rail, railItemKey} = kit.load('src/core/ui/components/Rail.tsx');
  const photo = 'https://images.filmhost.net/assets/images/actors/thumb/nm0005251.jpg';
  const moss = {kind: 'person', name: 'Carrie-Anne Moss', role: 'Trinity', profilePath: photo};
  const reeves = {kind: 'person', name: 'Keanu Reeves', role: 'Neo', profilePath: null};
  const view = render(React.createElement(Rail, {title: 'Cast', variant: 'person', surface: 'other', status: 'ready', items: [reeves, moss]}));
  const shown = texts(view.root);
  assert.ok(shown.includes('Carrie-Anne Moss') && shown.includes('Trinity') && shown.includes('Keanu Reeves') && shown.includes('Neo'));
  assert.equal(findByProp(view.root, 'aria-label', 'Keanu Reeves, Neo').length, 0);
  assert.deepEqual(view.root.findAll((node) => typeof node.type === 'string' && typeof node.props.href === 'string'), []);
  assert.deepEqual(view.root.findAll((node) => typeof node.type === 'string' && node.props.role === 'button'), []);
  assert.deepEqual(hosts(view.root, 'ExpoImage').map((node) => node.props.source.uri), [photo]);
  assert.equal(railItemKey(moss), 'cast:Carrie-Anne Moss:Trinity');
  assert.equal(railItemKey(reeves), 'cast:Keanu Reeves:Neo');
});

function flat(style) {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

test('web rails pad with the CSS clamp gutter at every width, so server HTML and hydration agree', () => {
  const clamp = 'clamp(16px, 2.5vw, 32px)';
  for (const width of [390, 700, 1280]) {
    const kit = createKit({web: true});
    kit.rn.setWindowDimensions({width});
    const {Rail} = kit.load('src/core/ui/components/Rail.tsx');
    const ready = render(React.createElement(Rail, {title: 'Popular', items: MEDIA, status: 'ready', surface: 'home', seeAll: {href: '/search?sort=popular'}}));
    const list = flat(hosts(ready.root, 'FlatList')[0].props.contentContainerStyle);
    assert.equal(list.paddingLeft, clamp, `${width}`);
    assert.equal(list.paddingRight, clamp, `${width}`);
    const [region] = findByProp(ready.root, 'role', 'region');
    const header = flat(region.props.children[0].props.style);
    assert.equal(header.paddingLeft, clamp);
    assert.equal(header.paddingRight, `calc(${clamp} - 8px)`);
    const loading = render(React.createElement(Rail, {title: 'Popular', items: [], status: 'loading', surface: 'home'}));
    assert.equal(flat(findByProp(loading.root, 'aria-busy', true)[0].props.style).paddingLeft, clamp);
  }
  const {railGutter} = createKit({web: true}).load('src/core/ui/components/Rail.tsx');
  assert.deepEqual(railGutter(16), {paddingLeft: clamp, paddingRight: clamp});
});

test('Android rails pad with the window class gutter', () => {
  const kit = createKit();
  kit.rn.setWindowDimensions({width: 1280});
  const {Rail, railGutter} = kit.load('src/core/ui/components/Rail.tsx');
  const view = render(React.createElement(Rail, {title: 'Popular', items: MEDIA, status: 'ready', surface: 'home'}));
  const list = flat(hosts(view.root, 'FlatList')[0].props.contentContainerStyle);
  assert.equal(list.paddingLeft, 32);
  assert.equal(list.paddingRight, 32);
  assert.deepEqual(railGutter(16, 8), {paddingLeft: 16, paddingRight: 8});
});

test('landscape rails size cards from the poster width, mark every card New when asked, and pass subtitles through', () => {
  const kit = createKit();
  const {Rail, railCardWidth} = kit.load('src/core/ui/components/Rail.tsx');
  const {LANDSCAPE_SCALE} = kit.load('src/core/ui/components/MediaCard.tsx');
  assert.equal(railCardWidth('landscape', 112), Math.round(112 * LANDSCAPE_SCALE));
  assert.equal(railCardWidth('poster', 112), 112);
  const items = [{...MEDIA[0], subtitle: 'Latest S01E05'}, MEDIA[1]];
  const view = render(React.createElement(Rail, {title: 'Just Added', variant: 'landscape', markNew: true, items, status: 'ready', surface: 'home'}));
  assert.equal(texts(view.root).filter((text) => text === 'New').length, 2);
  assert.ok(texts(view.root).includes('Latest S01E05'));
  const loading = render(React.createElement(Rail, {title: 'Just Added', variant: 'landscape', items: [], status: 'loading', surface: 'home'}));
  const shapes = loading.root.findAll((node) => typeof node.type === 'string' && [node.props.style].flat(Infinity).some((style) => style?.aspectRatio === 16 / 9));
  assert.equal(shapes.length, 6);
  const web = createKit({web: true});
  const {railCardWidth: webWidth} = web.load('src/core/ui/components/Rail.tsx');
  assert.equal(webWidth('landscape', 112), 'clamp(213px, 22.8vw, 319px)');
  assert.equal(webWidth('poster', 112), 'clamp(112px, 12vw, 168px)');
});

test('a landscape rail with the poster fallback shows backdrop cards, and a poster card for an entry without a backdrop', () => {
  const kit = createKit();
  kit.rn.setWindowDimensions({width: 390});
  const {Rail, railCardWidth} = kit.load('src/core/ui/components/Rail.tsx');
  const withBackdrop = entry('movie:603', 'The Matrix', 1999, '/matrixposter1.jpg');
  withBackdrop.snapshot.backdropPath = '/matrixbackdrop.jpg';
  withBackdrop.snapshot.rating = 8.7;
  const posterOnly = entry('movie:604', 'The Matrix Reloaded', 2003, '/reloadedposter.jpg');
  const items = [withBackdrop, posterOnly].map((media) => ({kind: 'media', media}));
  const view = render(React.createElement(Rail, {title: 'Watchlist', variant: 'landscape', posterFallback: true, items, status: 'ready', surface: 'home'}));
  const ratio = (value) => view.root.findAll((node) => node.type === 'View' && [node.props.style].flat(Infinity).some((style) => style?.aspectRatio === value));
  assert.equal(ratio(16 / 9).length, 1);
  assert.equal(ratio(2 / 3).length, 1);
  const uris = hosts(view.root, 'ExpoImage').map((node) => node.props.source.uri);
  assert.ok(uris[0].includes('matrixbackdrop'));
  assert.ok(uris[1].includes('reloadedposter'));
  const names = hosts(view.root, 'Pressable').map((node) => node.props['aria-label']).filter(Boolean);
  assert.deepEqual(names.slice(0, 2), ['The Matrix, 1999, Movie, rated 8.7 out of 10', 'The Matrix Reloaded, 2003, Movie']);
  const widths = findByProp(view.root, 'role', 'listitem')
    .map((node) => node.findAll((child) => child.type === 'View' && child.props.dataSet?.surface === 'home')[0])
    .map((card) => [card.props.style].flat(Infinity).find((style) => style?.width !== undefined)?.width);
  assert.ok(widths[0] > widths[1], `${widths}`);
  assert.equal(railCardWidth('landscape', widths[1]), widths[0]);
  const plain = render(React.createElement(Rail, {title: 'Just Added', variant: 'landscape', items, status: 'ready', surface: 'home'}));
  const plainRatio = plain.root.findAll((node) => node.type === 'View' && [node.props.style].flat(Infinity).some((style) => style?.aspectRatio === 16 / 9));
  assert.equal(plainRatio.length, 2);
});
