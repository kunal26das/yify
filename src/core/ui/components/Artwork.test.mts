import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, findByProp, hosts, render, spy, texts} from '../testing/kit.mts';

test('artwork loads the TMDB size, keeps its aspect ratio and draws the hairline', () => {
  const kit = createKit();
  const {Artwork} = kit.load<typeof import('@/core/ui/components/Artwork')>('src/core/ui/components/Artwork.tsx');
  const view = render(React.createElement(Artwork, {kind: 'poster', path: '/abcdefghijk.jpg', size: 'w342', width: 120, alt: 'Poster for The Matrix'}));
  const [frame] = findByProp(view.root, 'role', 'img');
  assert.equal(frame.props['aria-label'], 'Poster for The Matrix');
  const style = Object.assign({}, ...[frame.props.style].flat(Infinity).filter(Boolean));
  assert.equal(style.aspectRatio, 2 / 3);
  assert.equal(style.backgroundColor, '#1F222C');
  const [image] = hosts(view.root, 'ExpoImage');
  assert.equal(image.props.source.uri, 'https://image.tmdb.org/t/p/w342/abcdefghijk.jpg');
  assert.equal(image.props.recyclingKey, '/abcdefghijk.jpg');
  assert.equal(image.props.transition, 200);
  assert.equal(image.props.accessible, false);
  const hairline = hosts(view.root, 'View').find((node) => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean)).borderWidth === 1);
  const hairlineStyle = Object.assign({}, ...[hairline!.props.style].flat(Infinity).filter(Boolean));
  assert.equal(hairlineStyle.borderColor, '#2B303C');
  assert.equal(hairlineStyle.opacity, 0.5);
});

test('decorative artwork is hidden, and a failed load shows the fallback title', () => {
  const kit = createKit();
  const {Artwork} = kit.load<typeof import('@/core/ui/components/Artwork')>('src/core/ui/components/Artwork.tsx');
  const view = render(React.createElement(Artwork, {kind: 'backdrop', path: '/abcdefghijk.jpg', size: 'w780', width: '100%', alt: '', decorative: true, fallbackLabel: 'The Matrix'}));
  assert.equal(findByProp(view.root, 'role', 'img').length, 0);
  assert.equal(hosts(view.root, 'View')[0].props['aria-hidden'], true);
  act(() => hosts(view.root, 'ExpoImage')[0].props.onError({error: 'boom'}));
  assert.equal(hosts(view.root, 'ExpoImage').length, 0);
  assert.deepEqual(texts(view.root), ['The Matrix']);
  const missing = render(React.createElement(Artwork, {kind: 'poster', path: null, size: 'w342', width: 100, alt: 'Poster', fallbackLabel: 'Old Title'}));
  assert.deepEqual(texts(missing.root), ['Old Title']);
});

test('absolute catalog artwork loads as given and never counts toward the TMDB image host switch', () => {
  const kit = createKit();
  const host = {useImageHostMode: () => 'direct', reportImageLoad: spy(), reportImageError: spy()};
  const {Artwork} = kit.load<typeof import('@/core/ui/components/Artwork')>('src/core/ui/components/Artwork.tsx', {'../imageHost': host});
  const cover = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/medium-cover.jpg';
  const view = render(React.createElement(Artwork, {kind: 'poster', path: cover, size: 'w342', width: 120, alt: 'Poster for The Matrix', fallbackLabel: 'The Matrix'}));
  const [image] = hosts(view.root, 'ExpoImage');
  assert.equal(image.props.source.uri, cover);
  assert.equal(image.props.recyclingKey, cover);
  assert.equal(image.props.onLoad, undefined);
  act(() => image.props.onError({error: 'boom'}));
  assert.deepEqual(texts(view.root), ['The Matrix']);
  const tmdb = render(React.createElement(Artwork, {kind: 'poster', path: '/abcdefghijk.jpg', size: 'w342', width: 120, alt: 'Poster'}));
  const [tmdbImage] = hosts(tmdb.root, 'ExpoImage');
  tmdbImage.props.onLoad();
  act(() => tmdbImage.props.onError({error: 'boom'}));
  assert.equal(host.reportImageLoad.calls.length, 1);
  assert.equal(host.reportImageError.calls.length, 1);
  const unsafe = render(React.createElement(Artwork, {kind: 'poster', path: 'http://images.filmhost.net/x.jpg', size: 'w342', width: 120, alt: 'Poster', fallbackLabel: 'Plain'}));
  assert.equal(hosts(unsafe.root, 'ExpoImage').length, 0);
  assert.deepEqual(texts(unsafe.root), ['Plain']);
});
