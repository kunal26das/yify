import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AccessibilityActionInfo} from 'react-native';
import {React, act, createKit, findByProp, hosts, press, render, spy, texts} from '../testing/kit.mts';
import {PROVIDER, entry, title} from '../testing/fixtures.mts';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';

test('the card is one control named with title, year, type, rating, watched and provider', () => {
  const kit = createKit();
  const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const onOpen = spy();
  const item = title(603, 'The Matrix', 1999);
  const view = render(React.createElement(MediaCard, {item, width: 112, surface: 'home', watched: true, provider: PROVIDER, onOpen}));
  const [card] = hosts(view.root, 'Pressable');
  assert.equal(card.props['aria-label'], 'The Matrix, 1999, Movie, rated 7.8 out of 10, watched, on Netflix');
  assert.equal(card.props.role, 'button');
  press(card);
  assert.deepEqual(onOpen.calls, [[item]]);
  assert.ok(texts(view.root).includes('The Matrix'));
  const artwork = findByProp(view.root, 'aria-hidden', true).find((node) => node.type === 'View' && node.props.role === undefined);
  assert.ok(artwork);
});

test('TV shows read "TV show", low-vote ratings are hidden and saved entries keep their poster', () => {
  const kit = createKit();
  const {mediaCardFacts, mediaCardName} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const show = title(1399, 'Game of Thrones', 2011, {type: 'tv', voteCount: 3});
  assert.equal(mediaCardName(mediaCardFacts(show)), 'Game of Thrones, 2011, TV show');
  const unknownVotes = title(8462, 'Avengers: Infinity War', 2018, {voteCount: null});
  assert.equal(mediaCardName(mediaCardFacts(unknownVotes)), 'Avengers: Infinity War, 2018, Movie, rated 7.8 out of 10');
  const saved = entry('movie:603', 'The Matrix', 1999, '/abcdefghijk.jpg');
  assert.equal(mediaCardName(mediaCardFacts(saved)), 'The Matrix, 1999, Movie');
  assert.equal(mediaCardFacts(saved).posterPath, '/abcdefghijk.jpg');
  assert.equal(mediaCardName(mediaCardFacts(entry('tv:944947', 'Game of Thrones', 2011))), 'Game of Thrones, 2011, TV show');
  assert.deepEqual([mediaCardFacts(saved).type, mediaCardFacts(entry('tv:944947', 'Game of Thrones', 2011)).type], ['movie', 'tv']);
});

test('a subtitle shows under the title and joins the card name after the type', () => {
  const kit = createKit();
  const {MediaCard, mediaCardFacts, mediaCardName} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const show = title(9100001, 'Harbor Lights', null, {type: 'tv', rating: null, voteCount: null});
  assert.equal(mediaCardName(mediaCardFacts(show), {subtitle: 'Latest S01E05'}), 'Harbor Lights, TV show, Latest S01E05');
  assert.equal(mediaCardName(mediaCardFacts(show), {subtitle: null}), 'Harbor Lights, TV show');
  const view = render(React.createElement(MediaCard, {item: show, width: 112, surface: 'other', subtitle: 'Latest S01E05', onOpen: spy()}));
  const [card] = hosts(view.root, 'Pressable');
  assert.equal(card.props['aria-label'], 'Harbor Lights, TV show, Latest S01E05');
  const shown = texts(view.root);
  assert.ok(shown.indexOf('Latest S01E05') > shown.indexOf('Harbor Lights'));
  const plain = render(React.createElement(MediaCard, {item: show, width: 112, surface: 'other', onOpen: spy()}));
  assert.equal(texts(plain.root).includes('Latest S01E05'), false);
});

test('Android quick actions use long-press and TalkBack custom actions', () => {
  const kit = createKit();
  const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const more = spy();
  const toggle = spy();
  const watched = spy();
  const view = render(React.createElement(MediaCard, {item: title(603, 'The Matrix', 1999), width: 112, surface: 'home', onOpen: spy(), onQuickActions: more, inWatchlist: true, onToggleWatchlist: toggle, onMarkWatched: watched}));
  const [card] = hosts(view.root, 'Pressable');
  assert.equal(card.props.onLongPress, more);
  assert.deepEqual(card.props.accessibilityActions.map((action: AccessibilityActionInfo) => action.label), ['Remove from watchlist', 'Mark watched', 'More actions']);
  act(() => card.props.onAccessibilityAction({nativeEvent: {actionName: 'toggleWatchlist'}}));
  act(() => card.props.onAccessibilityAction({nativeEvent: {actionName: 'markWatched'}}));
  act(() => card.props.onAccessibilityAction({nativeEvent: {actionName: 'moreActions'}}));
  assert.deepEqual([toggle.calls.length, watched.calls.length, more.calls.length], [1, 1, 1]);
  assert.equal(findByProp(view.root, 'aria-label', 'More actions for The Matrix').length, 0);
});

test('on web the card is a link to its title page with a separate More actions button', () => {
  const kit = createKit({web: true});
  const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const more = spy();
  const view = render(React.createElement(MediaCard, {item: title(603, 'The Matrix', 1999), variant: 'ranked', rank: 1, width: 112, surface: 'home', onOpen: spy(), onQuickActions: more}));
  const [card, moreButton] = hosts(view.root, 'Pressable');
  assert.equal(card.props.role, 'link');
  assert.equal(card.props.href, '/title/movie/603-the-matrix');
  assert.equal(moreButton.props['aria-label'], 'More actions for The Matrix');
  assert.equal(hosts(card, 'Pressable').length, 1);
  press(moreButton);
  assert.equal(more.calls.length, 1);
  const rank = hosts(view.root, 'Text').find((node) => node.props.children === '1');
  assert.equal(rank!.props['aria-hidden'], true);
  const saved = render(React.createElement(MediaCard, {item: entry('tv:944947', 'Game of Thrones'), width: 112, surface: 'library', onOpen: spy()}));
  assert.equal(hosts(saved.root, 'Pressable')[0].props.href, '/title/tv/944947');
});

test('landscape cards show the backdrop at 16:9, fall back to the poster, and carry the New badge in their name', () => {
  const kit = createKit();
  const {MediaCard, NEW_BADGE_LABEL} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const item = title(603, 'The Matrix', 1999, {backdropPath: '/backdrop1234.jpg'});
  const view = render(React.createElement(MediaCard, {item, variant: 'landscape', width: 213, surface: 'home', isNew: true, onOpen: spy()}));
  assert.equal(hosts(view.root, 'Pressable')[0].props['aria-label'], 'The Matrix, 1999, Movie, rated 7.8 out of 10, new');
  assert.equal(NEW_BADGE_LABEL, 'New');
  assert.ok(texts(view.root).includes('New'));
  const frames = hosts(view.root, 'View').filter((node) => [node.props.style].flat().some((style) => style?.aspectRatio === 16 / 9));
  assert.equal(frames.length, 1);
  assert.ok(hosts(view.root, 'ExpoImage')[0].props.source.uri.includes('backdrop1234'));
  const poster = render(React.createElement(MediaCard, {item: title(604, 'The Matrix Reloaded', 2003), variant: 'landscape', width: 213, surface: 'home', onOpen: spy()}));
  assert.ok(hosts(poster.root, 'ExpoImage')[0].props.source.uri.includes('abcdefghijk'));
  assert.equal(texts(poster.root).includes('New'), false);
});

test('a landscape card shows its subtitle under the title and joins it to the card name', () => {
  const kit = createKit();
  const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const show = title(9100001, 'Harbor Lights', null, {type: 'tv', rating: null, voteCount: null});
  const view = render(React.createElement(MediaCard, {item: show, variant: 'landscape', width: 213, surface: 'home', subtitle: 'Latest S01E05', onOpen: spy()}));
  assert.equal(hosts(view.root, 'Pressable')[0].props['aria-label'], 'Harbor Lights, TV show, Latest S01E05');
  assert.ok(texts(view.root).includes('Latest S01E05'));
});

test('saved entries show the rating and backdrop their snapshots carry, and older snapshots show neither', () => {
  const kit = createKit();
  const {MediaCard, mediaCardFacts, mediaCardName} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const saved = entry('movie:603', 'The Matrix', 1999, '/abcdefghijk.jpg');
  saved.snapshot.rating = 8.7;
  saved.snapshot.backdropPath = '/backdrop1234.jpg';
  assert.deepEqual(mediaCardFacts(saved), {title: 'The Matrix', year: 1999, type: 'movie', rating: 8.7, posterPath: '/abcdefghijk.jpg', backdropPath: '/backdrop1234.jpg'});
  assert.equal(mediaCardName(mediaCardFacts(saved)), 'The Matrix, 1999, Movie, rated 8.7 out of 10');
  const view = render(React.createElement(MediaCard, {item: saved, variant: 'landscape', width: 213, surface: 'home', onOpen: spy()}));
  assert.ok(hosts(view.root, 'ExpoImage')[0].props.source.uri.includes('backdrop1234'));
  assert.ok(texts(view.root).includes('8.7'));
  const older = entry('movie:604', 'The Matrix Reloaded', 2003, '/abcdefghijk.jpg');
  assert.deepEqual([mediaCardFacts(older).rating, mediaCardFacts(older).backdropPath], [null, null]);
});

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

function hostView(node: TestInstance): TestInstance | null {
  let current = node.parent;
  while (current !== null && current.type !== 'View') current = current.parent;
  return current;
}

function titleBlock(view: RenderResult, name: string) {
  const text = hosts(view.root, 'Text').filter((node) => node.props.children === name).at(-1);
  const column = hostView(text!);
  return {text, column, caption: hostView(column!)};
}

function lastHostChild(node: TestInstance) {
  return hosts(node, 'View').filter((child) => hostView(child) === node).at(-1);
}

test('a row caption can shrink, so a long title wraps inside the card instead of running off its edge', () => {
  for (const web of [false, true]) {
    const kit = createKit({web});
    const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
    const name = 'The Lord of the Rings: The Fellowship of the Ring';
    const view = render(React.createElement(MediaCard, {item: title(120, name, 2001), variant: 'row', width: '100%', surface: 'library', onOpen: spy()}));
    const {caption} = titleBlock(view, name);
    assert.equal(flat(caption!.props.style).flexShrink, 1);
    assert.equal(flat(caption!.props.style).minWidth, 0);
  }
});

test('on web the More actions button sits beside the meta line, so the title keeps the whole card width', () => {
  const kit = createKit({web: true});
  const {MediaCard} = kit.load<typeof import('@/core/ui/components/MediaCard')>('src/core/ui/components/MediaCard.tsx');
  const name = 'Ghostbusters: Afterlife';
  const view = render(React.createElement(MediaCard, {item: entry('movie:38982', name, 2021), width: 101, surface: 'library', onOpen: spy(), onQuickActions: spy()}));
  const {caption, column} = titleBlock(view, name);
  assert.equal(flat(caption!.props.style).paddingRight, undefined);
  const meta = lastHostChild(column!);
  assert.equal(flat(meta!.props.style).paddingRight, 24);
  assert.equal(flat(meta!.props.style).minHeight, 24);
  const more = findByProp(view.root, 'aria-label', `More actions for ${name}`)[0];
  let holder: TestInstance | null = more;
  while (holder !== null && flat(holder.props.style).position !== 'absolute') holder = holder.parent;
  assert.deepEqual({right: flat(holder!.props.style).right, bottom: flat(holder!.props.style).bottom}, {right: -8, bottom: -8});
  const plain = render(React.createElement(MediaCard, {item: entry('movie:38982', name, 2021), width: 101, surface: 'library', onOpen: spy()}));
  const bare = lastHostChild(titleBlock(plain, name).column!);
  assert.equal(flat(bare!.props.style).paddingRight, undefined);
  assert.equal(flat(bare!.props.style).minHeight, undefined);
});
