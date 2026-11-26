const assert = require('node:assert/strict');
const {test} = require('node:test');
const TestRenderer = require('react-test-renderer');
const {React, act, createKit, spy} = require('../../../core/ui/testing/kit.cjs');

const {act: rendererAct} = TestRenderer;

function fakeDom() {
  const children = [];
  const host = {
    appendChild(child) {
      children.push(child);
      child.parent = host;
    },
  };
  globalThis.document = {
    createElement: (tagName) => ({tagName, remove: spy()}),
  };
  globalThis.window = {location: {origin: 'https://yify.expo.app'}};
  return {host, children};
}

function setup(load) {
  const kit = createKit({web: true});
  const players = [];
  const api = {
    PlayerState: {ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5},
    Player: function Player(element, options) {
      const player = {element, options, playVideo: spy(), destroy: spy()};
      players.push(player);
      return player;
    },
  };
  const loader = spy(load ?? (() => Promise.resolve(api)));
  const mod = kit.load('src/features/player/platform/TrailerPlayer.web.tsx', {'./youtubeIframeApi.web': {loadYouTubeIframeApi: loader}});
  const callbacks = {onReady: spy(), onPlaying: spy(), onError: spy(), onLoadTimeout: spy()};
  return {mod, players, loader, callbacks, api};
}

async function mount(mod, props, node) {
  let renderer;
  await rendererAct(async () => {
    renderer = TestRenderer.create(React.createElement(mod.TrailerPlayer, props), {createNodeMock: () => node});
  });
  return renderer;
}

test('the web player mounts only through the IFrame API on youtube-nocookie with tap-to-play parameters', async () => {
  const {host, children} = fakeDom();
  const {mod, players, callbacks} = setup();
  const renderer = await mount(mod, {videoId: 'FVI84Dfx2-I', width: 640, height: 360, captions: true, ...callbacks}, host);
  assert.equal(players.length, 1);
  const [player] = players;
  assert.equal(player.element, children[0]);
  assert.equal(player.options.host, 'https://www.youtube-nocookie.com');
  assert.equal(player.options.videoId, 'FVI84Dfx2-I');
  assert.equal(player.options.width, '100%');
  assert.equal(player.options.height, '100%');
  assert.deepEqual(player.options.playerVars, {autoplay: 1, playsinline: 1, rel: 0, controls: 1, cc_load_policy: 1, origin: 'https://yify.expo.app'});
  act(() => player.options.events.onReady({target: player}));
  assert.equal(player.playVideo.calls.length, 1);
  assert.equal(callbacks.onReady.calls.length, 1);
  act(() => player.options.events.onStateChange({target: player, data: 3}));
  assert.equal(callbacks.onPlaying.calls.length, 0);
  act(() => player.options.events.onStateChange({target: player, data: 1}));
  assert.equal(callbacks.onPlaying.calls.length, 1);
  act(() => player.options.events.onError({target: player, data: 150}));
  assert.deepEqual(callbacks.onError.calls, [['embed_not_allowed']]);
  await rendererAct(async () => renderer.unmount());
  assert.equal(player.destroy.calls.length, 1);
  assert.equal(children[0].remove.calls.length, 1);
});

test('captions off sets cc_load_policy to 0', async () => {
  const {host} = fakeDom();
  const {mod, players, callbacks} = setup();
  await mount(mod, {videoId: 'FVI84Dfx2-I', width: 640, height: 360, captions: false, ...callbacks}, host);
  assert.equal(players[0].options.playerVars.cc_load_policy, 0);
});

test('an IFrame API that never loads reports the load timeout and creates no player', async () => {
  const {host} = fakeDom();
  const {mod, players, callbacks} = setup(() => Promise.reject(new Error('api_timeout')));
  await mount(mod, {videoId: 'FVI84Dfx2-I', width: 640, height: 360, captions: false, ...callbacks}, host);
  assert.equal(callbacks.onLoadTimeout.calls.length, 1);
  assert.equal(players.length, 0);
});
