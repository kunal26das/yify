import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Consent, Preferences} from '@/core/domain/preferences';
import type {Video} from '@/core/domain/title';
import type {TrailerPlayerProps} from '@/features/player/platform/TrailerPlayer';
import type {TrailerFrameProps} from '@/features/player/public/TrailerFrame';
import {React, act, createKit, findByProp, flatStyle, hosts, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {KitOptions} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';
import type {RnMock} from '../../../../tests/helpers/rnMock.mts';

interface SetupOptions {
  insets?: KitOptions['insets'];
  size?: {width: number; height: number};
  consented?: boolean;
  captions?: boolean;
}

const VIDEO: Video = {key: 'FVI84Dfx2-I', type: 'Trailer', name: 'Official Trailer', official: true, language: 'en', publishedAt: null};

function setup(options: SetupOptions = {}) {
  const kit = createKit(options.insets ? {insets: options.insets} : {});
  (kit.rn as RnMock & {StatusBar?: string}).StatusBar = 'StatusBar';
  if (options.size) kit.rn.setWindowDimensions(options.size);
  const consent: Consent = {analytics: false, youtube: options.consented === true, noticeVersion: '', decidedAt: null};
  const calls = {
    setPlayerOpen: spy(),
    reportTrailerState: spy(),
    reportOperation: spy(),
    track: spy(),
    setConsent: spy((patch: Partial<Consent>) => Object.assign(consent, patch)),
    openUrl: spy(() => Promise.resolve(true)),
  };
  const players: TrailerPlayerProps[] = [];
  function FakePlayer(props: TrailerPlayerProps) {
    players.push(props);
    return React.createElement('TrailerPlayer', props);
  }
  const mod = kit.load<typeof import('@/features/player/public/TrailerFrame')>('src/features/player/public/TrailerFrame.tsx', {
    '@/core/ui/overlays': {setPlayerOpen: calls.setPlayerOpen, usePlayerOpen: () => false},
    '@/features/monetization/public/ads': {reportTrailerState: calls.reportTrailerState},
    '@/core/platform/telemetry/operations': {reportOperation: calls.reportOperation},
    '@/core/platform/telemetry/events': {track: calls.track, contentId: (type: string, id: number) => `${type}:${id}`},
    '@/features/settings/public/consent': {useConsent: () => ({...consent}), setConsent: calls.setConsent},
    '@/features/settings/public/preferences': {usePreferences: <Selected,>(select: (preferences: Pick<Preferences, 'trailerCaptions'>) => Selected) => select({trailerCaptions: options.captions === true})},
    '@/core/platform/openUrl': {openUrl: calls.openUrl},
    '../platform/TrailerPlayer': {TrailerPlayer: FakePlayer},
  });
  const onClose = spy();
  const props: TrailerFrameProps = {open: true, onClose, video: VIDEO, title: 'The Matrix', titleKey: 'movie:603', surface: 'title', backdropPath: '/tlm8UkiQsitc8rSuIAscQDCnP8d.jpg'};
  const element = (overrides: Partial<TrailerFrameProps> = {}) => React.createElement(mod.TrailerFrame, {...props, ...overrides});
  return {kit, mod, calls, players, onClose, element};
}

function pressables(root: TestInstance): TestInstance[] {
  return hosts(root, 'Pressable');
}

function byText(root: TestInstance, label: string): TestInstance {
  const match = pressables(root).find((node) => texts(node).includes(label));
  assert.ok(match, `no pressable labelled ${label}`);
  return match;
}

function livePlayer(root: TestInstance): TestInstance[] {
  return hosts(root, 'TrailerPlayer');
}

const INSETS = {top: 24, bottom: 16};
const HEADER = 64;
const MEDIA_SCRIM = 'rgba(0, 0, 0, 0.6)';

function mediaOf(root: TestInstance): TestInstance {
  const [node] = findByProp(root, 'testID', 'trailer-media');
  assert.ok(node, 'no media rectangle');
  return node;
}

function sheetBody(root: TestInstance): TestInstance {
  const [body] = hosts(root, 'ScrollView');
  assert.ok(body, 'no sheet body');
  return body;
}

function assertOnlyInsideMedia(root: TestInstance): void {
  const media = pressables(mediaOf(root));
  const body = pressables(sheetBody(root));
  assert.ok(body.length > 0);
  assert.ok(body.every((node) => media.includes(node)), 'every control in the body sits inside the media rectangle');
}

function assertOnBackdrop(root: TestInstance): void {
  const media = mediaOf(root);
  assert.ok(hosts(media, 'View').some((node) => flatStyle(node.props.style).backgroundColor === MEDIA_SCRIM), 'the backdrop is scrimmed');
  assert.equal(hosts(media, 'ExpoImage').length, 1);
  assert.equal(livePlayer(root).length, 0);
}

test('the first trailer shows the YouTube agreement panel with its three links and no player behind it', () => {
  const {mod, calls, element} = setup();
  const view = render(element());
  const shown = texts(view.root);
  assert.ok(shown.includes('Trailer: The Matrix'));
  assert.ok(shown.includes('Trailers play from YouTube'));
  assert.ok(shown.includes(mod.TRAILER_COPY.consentBody));
  assert.match(mod.TRAILER_COPY.consentBody, /^YouTube receives your IP address and what you watch, and may set cookies\. By playing, you agree to the \S+ Privacy Policy and the YouTube Terms of Service\.$/);
  assert.equal(livePlayer(view.root).length, 0);
  const links = [mod.TRAILER_COPY.privacyPolicy, 'YouTube Terms of Service', 'Google Privacy Policy'];
  for (const label of links) press(byText(view.root, label));
  assert.deepEqual(calls.openUrl.calls.map(([url]) => url), [
    'https://yify.expo.app/privacy.html',
    'https://www.youtube.com/t/terms',
    'https://policies.google.com/privacy',
  ]);
  for (const label of links) assert.equal(byText(view.root, label).props.accessibilityRole, 'link');
  assert.deepEqual(calls.reportTrailerState.calls, [['requested']]);
  assert.deepEqual(calls.setPlayerOpen.calls, [[true]]);
});

test('Play trailer on the panel records the agreement and mounts the player within the same tap', () => {
  const {calls, players, element} = setup({captions: true});
  const view = render(element());
  press(byText(view.root, 'Play trailer'));
  assert.deepEqual(calls.setConsent.calls, [[{youtube: true}]]);
  const [player] = livePlayer(view.root);
  assert.ok(player);
  assert.equal(player.props.videoId, 'FVI84Dfx2-I');
  assert.equal(player.props.captions, true);
  assert.equal(texts(view.root).includes('Trailers play from YouTube'), false);
  assert.equal(players.length >= 1, true);
});

test('Not now closes the frame without agreeing or playing', () => {
  const {calls, onClose, element} = setup();
  const view = render(element());
  press(byText(view.root, 'Not now'));
  assert.equal(onClose.calls.length, 1);
  assert.equal(calls.setConsent.calls.length, 0);
  assert.equal(livePlayer(view.root).length, 0);
});

test('with consent recorded the player mounts at once; the first PLAYING reports playing and trailer_start once', () => {
  const {calls, element} = setup({consented: true});
  const view = render(element());
  const [player] = livePlayer(view.root);
  act(() => player.props.onReady());
  act(() => player.props.onPlaying());
  act(() => player.props.onPlaying());
  assert.deepEqual(calls.reportTrailerState.calls, [['requested'], ['playing']]);
  assert.deepEqual(calls.track.calls, [[{name: 'trailer_start', params: {content_type: 'movie', content_id: 'movie:603', surface: 'title'}}]]);
  assert.deepEqual(calls.reportOperation.calls, [['player.start', 'ok', {attributes: {result: 'playing', surface: 'title'}}]]);
});

test('no PLAYING within 4 s of ready counts as blocked autoplay and leaves the player in place', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {calls, element} = setup({consented: true});
  const view = render(element({surface: 'home'}));
  act(() => livePlayer(view.root)[0].props.onReady());
  act(() => t.mock.timers.tick(3999));
  assert.equal(calls.reportOperation.calls.length, 0);
  act(() => t.mock.timers.tick(1));
  assert.deepEqual(calls.reportOperation.calls, [['player.start', 'blocked', {attributes: {result: 'blocked', surface: 'home'}}]]);
  assert.equal(livePlayer(view.root).length, 1);
  act(() => livePlayer(view.root)[0].props.onPlaying());
  assert.equal(calls.reportOperation.calls.length, 1);
  assert.deepEqual(calls.reportTrailerState.calls, [['requested'], ['playing']]);
  assert.equal(calls.track.calls[0][0].params.surface, 'home');
});

test('a YouTube error replaces the player with the error panel: Watch on YouTube and Close', () => {
  const {calls, onClose, element} = setup({consented: true});
  const view = render(element());
  act(() => livePlayer(view.root)[0].props.onError('embed_not_allowed'));
  assert.equal(livePlayer(view.root).length, 0);
  assert.ok(texts(mediaOf(view.root)).includes("This trailer can't play here."));
  assert.equal(hosts(mediaOf(view.root), 'View').some((node) => node.props.role === 'alert'), true);
  assertOnBackdrop(view.root);
  assertOnlyInsideMedia(view.root);
  press(byText(view.root, 'Watch on YouTube'));
  assert.deepEqual(calls.openUrl.calls, [['https://www.youtube.com/watch?v=FVI84Dfx2-I', {external: true}]]);
  press(byText(view.root, 'Close'));
  assert.equal(onClose.calls.length, 1);
  assert.deepEqual(calls.reportOperation.calls, [['player.start', 'blocked', {attributes: {result: 'error_embed_not_allowed', surface: 'title'}}]]);
  assert.equal(calls.track.calls.length, 0);
});

test('a load timeout shows "Couldn\'t load the trailer." and Try again remounts a fresh player', () => {
  const {calls, element} = setup({consented: true});
  const view = render(element());
  const first = livePlayer(view.root)[0];
  act(() => first.props.onLoadTimeout());
  assert.equal(livePlayer(view.root).length, 0);
  assert.ok(texts(mediaOf(view.root)).includes("Couldn't load the trailer."));
  assert.ok(byText(mediaOf(view.root), 'Watch on YouTube'));
  assertOnBackdrop(view.root);
  assertOnlyInsideMedia(view.root);
  press(byText(view.root, 'Try again'));
  assert.equal(livePlayer(view.root).length, 1);
  act(() => livePlayer(view.root)[0].props.onPlaying());
  assert.deepEqual(calls.reportOperation.calls.map(([, outcome, detail]) => [outcome, detail.attributes.result]), [['timeout', 'api_timeout'], ['ok', 'playing']]);
});

test('closing unmounts the player at once and reports stopped and the overlay flag', () => {
  const {calls, element} = setup({consented: true});
  const view = render(element());
  assert.equal(livePlayer(view.root).length, 1);
  view.update(element({open: false}));
  assert.equal(livePlayer(view.root).length, 0);
  assert.deepEqual(calls.reportTrailerState.calls, [['requested'], ['stopped']]);
  assert.deepEqual(calls.setPlayerOpen.calls, [[true], [false]]);
  view.update(element({open: true}));
  assert.deepEqual(calls.reportTrailerState.calls, [['requested'], ['stopped'], ['requested']]);
  view.unmount();
  assert.deepEqual(calls.setPlayerOpen.calls, [[true], [false], [true], [false]]);
});

test('compact windows get the fullscreen frame with a hidden status bar; larger windows get the dialog', () => {
  const compact = setup({consented: true});
  const phone = render(compact.element());
  assert.equal(hosts(phone.root, 'StatusBar').length, 1);
  const [player] = livePlayer(phone.root);
  assert.equal(player.props.width, 390);
  assert.equal(player.props.height, Math.floor((390 * 9) / 16));
  const phoneStage = flatStyle(mediaOf(phone.root).parent!.props.style);
  assert.equal(phoneStage.minHeight, 844 - INSETS.top - INSETS.bottom - HEADER, 'the stage fills the body, so the player is centred vertically');
  assert.equal(phoneStage.justifyContent, 'center');
  assert.ok(hosts(phone.root, 'Pressable').some((node) => node.props['aria-label'] === 'Close'));
  const wide = setup({consented: true, size: {width: 1280, height: 800}});
  const desktop = render(wide.element());
  assert.equal(hosts(desktop.root, 'StatusBar').length, 0);
  const [dialogPlayer] = livePlayer(desktop.root);
  assert.equal(dialogPlayer.props.width, 720);
  assert.equal(dialogPlayer.props.height, 405);
  const [stage] = hosts(desktop.root, 'View').filter((node) => node.props.style?.marginHorizontal === -24);
  assert.equal(stage.props.style.marginBottom + 16, 28, 'the dialog keeps its 28 px corner radius below the player, so the rounded corners never clip the iframe');
});

test('the player is never smaller than 200 by 200 and fits a landscape phone by height', () => {
  const {mod} = setup();
  assert.deepEqual(mod.playerSize(360, 600), {width: 360, height: 202});
  assert.deepEqual(mod.playerSize(150, 600), {width: 200, height: 200});
  assert.deepEqual(mod.playerSize(800, 280), {width: 497, height: 279});
  assert.equal(mod.trailerPresentation('compact', 800), 'fullscreen');
  assert.equal(mod.trailerPresentation(null, 800), 'fullscreen');
  assert.equal(mod.trailerPresentation('medium', 360), 'fullscreen');
  assert.equal(mod.trailerPresentation('medium', 900), 'dialog');
  assert.equal(mod.trailerPresentation('expanded', 800), 'dialog');
  assert.equal(mod.youtubeWatchUrl('a_b-c'), 'https://www.youtube.com/watch?v=a_b-c');
});

test('in the dialog the consent panel sits on the scrimmed backdrop inside the media rectangle, which grows with it instead of stacking under it (1366x657)', () => {
  const {mod, element} = setup({size: {width: 1366, height: 657}});
  const view = render(element());
  const media = mediaOf(view.root);
  const style = flatStyle(media.props.style);
  assert.equal(style.width, 720);
  assert.equal(style.minHeight, 405);
  assert.equal(style.height, undefined);
  assert.ok(texts(media).includes('Trailers play from YouTube'));
  for (const label of ['Play trailer', 'Not now', mod.TRAILER_COPY.privacyPolicy, mod.TRAILER_COPY.youtubeTerms, mod.TRAILER_COPY.googlePrivacy]) assert.ok(byText(media, label));
  assertOnBackdrop(view.root);
  assertOnlyInsideMedia(view.root);
  const [image] = hosts(media, 'ExpoImage');
  assert.match(image.props.source.uri, /\/w1280\/tlm8UkiQsitc8rSuIAscQDCnP8d\.jpg$/);
  const stage = flatStyle(media.parent!.props.style);
  const below = (stage.marginBottom as number) + (flatStyle(sheetBody(view.root).props.contentContainerStyle).paddingBottom as number);
  assert.ok(style.minHeight + below <= 657 * 0.85 - HEADER, 'the 16:9 minimum plus the space under it fits the dialog body');
});

test('a timeout in the dialog keeps the media rectangle at the player size and puts Try again inside it (1366x657)', () => {
  const {element} = setup({consented: true, size: {width: 1366, height: 657}});
  const view = render(element());
  const playing = flatStyle(mediaOf(view.root).props.style);
  assert.deepEqual([playing.width, playing.height], [720, 405]);
  act(() => livePlayer(view.root)[0].props.onLoadTimeout());
  const style = flatStyle(mediaOf(view.root).props.style);
  assert.deepEqual([style.width, style.minHeight, style.height], [720, 405, undefined]);
  assert.ok(byText(mediaOf(view.root), 'Try again'));
  assertOnlyInsideMedia(view.root);
});

test('on a landscape phone the consent panel fills the fullscreen body and the player plus the stage padding fits the height (844x390)', () => {
  const {element} = setup({size: {width: 844, height: 390}});
  const view = render(element());
  const body = 390 - INSETS.top - INSETS.bottom - HEADER;
  assert.equal(hosts(view.root, 'StatusBar').length, 1);
  const consent = flatStyle(mediaOf(view.root).props.style);
  assert.deepEqual([consent.alignSelf, consent.minHeight, consent.height], ['stretch', body, undefined]);
  assertOnBackdrop(view.root);
  assertOnlyInsideMedia(view.root);
  press(byText(mediaOf(view.root), 'Play trailer'));
  const [player] = livePlayer(view.root);
  const stage = flatStyle(mediaOf(view.root).parent!.props.style);
  assert.equal(stage.minHeight, body);
  assert.equal(stage.justifyContent, 'center');
  assert.ok(stage.paddingVertical + player.props.height + stage.paddingVertical <= body, 'the player and the stage padding fit the body');
  assert.deepEqual([player.props.width, player.props.height], [451, 253]);
  const media = flatStyle(mediaOf(view.root).props.style);
  assert.deepEqual([media.width, media.height], [451, 253]);
});

test('a landscape cutout keeps the backdrop edge to edge and moves the panel and the player clear of the inset', () => {
  const {mod, element} = setup({size: {width: 844, height: 390}, insets: {top: 0, bottom: 24, left: 40, right: 0}});
  const view = render(element());
  const media = mediaOf(view.root);
  const artwork = hosts(media, 'View').find((node) => flatStyle(node.props.style).aspectRatio === 16 / 9);
  assert.equal(flatStyle(artwork!.props.style).width, 844);
  assert.ok(hosts(media, 'View').some((node) => {
    const style = flatStyle(node.props.style);
    return style.paddingLeft === 40 && style.paddingRight === 0 && texts(node).includes('Trailers play from YouTube');
  }));
  press(byText(media, 'Play trailer'));
  const [player] = livePlayer(view.root);
  const body = 390 - 24 - HEADER;
  assert.deepEqual({width: player.props.width, height: player.props.height}, mod.playerSize(844 - 40, body - 32));
  const stage = flatStyle(hosts(view.root, 'View').find((node) => node.props.testID === undefined && hosts(node, 'View').some((child) => child.props.testID === 'trailer-media') && flatStyle(node.props.style).justifyContent === 'center')!.props.style);
  assert.deepEqual([stage.paddingLeft, stage.paddingRight, stage.paddingVertical], [40, 0, 16]);
});

test('side insets narrow a width-bound fullscreen player to the safe area', () => {
  const {mod, element} = setup({consented: true, insets: {top: 24, bottom: 16, left: 30, right: 30}});
  const view = render(element());
  const [player] = livePlayer(view.root);
  assert.deepEqual({width: player.props.width, height: player.props.height}, mod.playerSize(390 - 60, 844 - 24 - 16 - HEADER - 32));
  assert.equal(player.props.width, 330);
});
