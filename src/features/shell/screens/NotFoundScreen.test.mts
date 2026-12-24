import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AnimeLink} from '@/features/anime/public/animeLink';
import {React, createKit, findByProp, press, render, texts} from '../../../core/ui/testing/kit.mts';

test('NotFoundScreen shows the B4.15 copy with Home and Search links', () => {
  const kit = createKit();
  const {NotFoundScreen, NOT_FOUND_COPY} = kit.load<typeof import('@/features/shell/screens/NotFoundScreen')>('src/features/shell/screens/NotFoundScreen.tsx');
  const view = render(React.createElement(NotFoundScreen));
  const shown = texts(view.root);
  for (const copy of [NOT_FOUND_COPY.title, NOT_FOUND_COPY.body, NOT_FOUND_COPY.home, NOT_FOUND_COPY.search]) assert.ok(shown.includes(copy), copy);
  assert.equal(NOT_FOUND_COPY.body, "The page you're looking for doesn't exist or has moved.");
  assert.equal(findByProp(view.root, 'role', 'main').length, 1);
  const buttons = findByProp(view.root, 'role', 'button');
  assert.ok(buttons.length >= 2);
  press(buttons.at(-2)!);
  press(buttons.at(-1)!);
  assert.deepEqual(kit.router.push.calls, [['/'], ['/search']]);
});

function loadNotFoundHeader(anime: AnimeLink | null = null) {
  const kit = createKit({web: true});
  const {NotFoundHeader} = kit.load<typeof import('@/features/shell/platform/NotFoundHeader.web')>('src/features/shell/platform/NotFoundHeader.web.tsx', {
    '@/features/account/public/session': {useSession: () => ({ready: true, signingIn: false, available: false, account: null, error: null})},
    '@/features/search/public/HeaderSearch': {HeaderSearch: () => React.createElement('HeaderSearch')},
    '@/features/anime/public/animeLink': {useAnimeLink: () => anime},
  });
  return {kit, NotFoundHeader};
}

test('on web the not-found page carries the header whose links still navigate', () => {
  const {kit, NotFoundHeader} = loadNotFoundHeader();
  const view = render(React.createElement(NotFoundHeader));
  assert.deepEqual(findByProp(view.root, 'role', 'banner').map((node) => node.props.dataSet.nav), ['header']);
  const links = findByProp(view.root, 'role', 'link');
  assert.equal(links.filter((node) => node.props['aria-current'] === 'page').length, 0);
  assert.equal(links.some((node) => node.props.href === '/anime'), false);
  const library = links.find((node) => node.props.href === '/library');
  press(library!, {button: 0, preventDefault: () => undefined});
  assert.deepEqual(kit.router.navigate.calls, [['/library']]);
});

test('for an entitled account the not-found header also carries the Anime link, as every v1 page did', () => {
  const {kit, NotFoundHeader} = loadNotFoundHeader({label: 'Anime', href: '/anime', icon: 'tv'});
  const view = render(React.createElement(NotFoundHeader));
  const anime = findByProp(view.root, 'role', 'link').filter((node) => node.props.href === '/anime');
  assert.equal(anime.length, 1);
  assert.equal(anime[0].props['aria-current'], undefined);
  press(anime[0], {button: 0, preventDefault: () => undefined});
  assert.deepEqual(kit.router.push.calls, [['/anime']]);
});
