import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Account, AuthSession} from '@/core/domain/account';
import type {AdaptiveNavigationProps} from '@/core/ui/navigation/AdaptiveNavigation';
import type {AnimeLink} from '@/features/anime/public/animeLink';
import type {PlusEntitlement, PlusStatus} from '@/features/monetization/public/types';
import {React, createKit, hosts, render, spy} from '../../../core/ui/testing/kit.mts';
import {tabProps} from '../../../core/ui/testing/tabs.mts';

interface PlusFixture {
  status: PlusStatus;
  entitlement: Pick<PlusEntitlement, 'billingIssue'>;
  ensureKnown: () => Promise<'free' | 'plus'>;
  openPaywall: () => void;
}

interface TabBarOptions {
  segments: string[];
  pathname: string;
  session?: AuthSession;
  plus?: PlusFixture;
  anime?: AnimeLink | null;
}

const SIGNED_OUT: AuthSession = {ready: true, signingIn: false, available: false, account: null, error: null};
const FREE: PlusFixture = {status: 'free', entitlement: {billingIssue: false}, ensureKnown: async () => 'free', openPaywall: () => undefined};

function HeaderSearch() {
  return React.createElement('HeaderSearch');
}

function loadTabBar({segments, pathname, session = SIGNED_OUT, plus = FREE, anime = null}: TabBarOptions) {
  const kit = createKit();
  const route = {segments, pathname};
  const trackScreen = spy();
  const mod = kit.load<typeof import('@/features/shell/public/AppTabBar')>('src/features/shell/public/AppTabBar.tsx', {
    'expo-router': {useSegments: () => route.segments, usePathname: () => route.pathname},
    '@/core/platform/telemetry/events': {trackScreen},
    '@/core/ui/navigation/AdaptiveNavigation': {AdaptiveNavigation: (props: AdaptiveNavigationProps) => React.createElement('Chrome', props)},
    '@/features/account/public/session': {useSession: () => session},
    '@/features/monetization/public/plus': {usePlus: () => plus},
    '@/features/search/public/HeaderSearch': {HeaderSearch},
    '@/features/anime/public/animeLink': {useAnimeLink: () => anime},
  });
  return {route, trackScreen, AppTabBar: mod.AppTabBar};
}

test('AppTabBar passes the tab state, header search, account and You badge to AdaptiveNavigation', () => {
  const account: Account = {uid: 'u1', name: null, email: 'ada@example.com', photoUrl: 'https://example.com/a.png'};
  const {AppTabBar} = loadTabBar({
    segments: ['(tabs)', '(home)'],
    pathname: '/',
    session: {...SIGNED_OUT, account},
    plus: {...FREE, entitlement: {billingIssue: true}},
  });
  const {props} = tabProps(2);
  const view = render(React.createElement(AppTabBar, props));
  const [chrome] = hosts(view.root, 'Chrome');
  assert.equal(chrome.props.state, props.state);
  assert.equal(chrome.props.navigateToTab, props.navigateToTab);
  assert.deepEqual(chrome.props.account, {name: 'ada@example.com', photoUrl: 'https://example.com/a.png'});
  assert.equal(chrome.props.youBadge, 'billing');
  assert.equal(chrome.props.headerSearch.type, HeaderSearch);
});

test('AppTabBar reports a screen view on every route focus with the B4.0.2 names', () => {
  const {route, trackScreen, AppTabBar} = loadTabBar({segments: ['(tabs)', '(home)'], pathname: '/'});
  const {props} = tabProps(0);
  const view = render(React.createElement(AppTabBar, props));
  assert.deepEqual(trackScreen.calls, [['home']]);
  route.segments = ['(tabs)', '(home)', 'title', 'movie', '[id]'];
  route.pathname = '/title/movie/603-the-matrix';
  view.update(React.createElement(AppTabBar, {...props}));
  route.pathname = '/title/movie/299536-avengers-infinity-war';
  view.update(React.createElement(AppTabBar, {...props}));
  route.segments = ['(tabs)', '(home)', 'title', 'tv', '[id]', 'season', '[season]'];
  route.pathname = '/title/tv/1399-game-of-thrones/season/1';
  view.update(React.createElement(AppTabBar, {...props}));
  assert.deepEqual(trackScreen.calls, [['home'], ['title_movie'], ['title_movie'], ['title_tv']]);
  const {AppTabBar: SignedOut} = loadTabBar({segments: ['(tabs)', '(you)', 'you'], pathname: '/you'});
  const [chrome] = hosts(render(React.createElement(SignedOut, props)).root, 'Chrome');
  assert.equal(chrome.props.account, null);
  assert.equal(chrome.props.youBadge, 'none');
});

test('replacing a movie URL with its canonical slug is the same screen, so it reports no second screen view', () => {
  const {route, trackScreen, AppTabBar} = loadTabBar({segments: ['(tabs)', '(home)', 'title', 'movie', '[id]'], pathname: '/title/movie/38698'});
  const {props} = tabProps(0);
  const view = render(React.createElement(AppTabBar, props));
  route.pathname = '/title/movie/38698-the-matrix-resurrections';
  view.update(React.createElement(AppTabBar, {...props}));
  assert.deepEqual(trackScreen.calls, [['title_movie']]);
  route.pathname = '/title/movie/603-the-matrix';
  view.update(React.createElement(AppTabBar, {...props}));
  assert.deepEqual(trackScreen.calls, [['title_movie'], ['title_movie']]);
});

test('an entitled account also gets v1\'s Anime link in the header, current on /anime, and nobody else does', () => {
  const {route, AppTabBar} = loadTabBar({segments: ['(tabs)', '(home)'], pathname: '/', anime: {label: 'Anime', href: '/anime', icon: 'tv'}});
  const {props} = tabProps(0);
  const view = render(React.createElement(AppTabBar, props));
  assert.deepEqual(hosts(view.root, 'Chrome')[0].props.extraLinks, [{label: 'Anime', href: '/anime', current: false}]);
  route.segments = ['(tabs)', '(home)', 'anime'];
  route.pathname = '/anime';
  view.update(React.createElement(AppTabBar, {...props}));
  assert.deepEqual(hosts(view.root, 'Chrome')[0].props.extraLinks, [{label: 'Anime', href: '/anime', current: true}]);
  const {AppTabBar: Free} = loadTabBar({segments: ['(tabs)', '(home)', 'anime'], pathname: '/anime'});
  assert.deepEqual(hosts(render(React.createElement(Free, props)).root, 'Chrome')[0].props.extraLinks, []);
});
