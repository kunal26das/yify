const assert = require('node:assert/strict');
const {test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const API_URL = 'https://www.youtube.com/iframe_api';

function fakeBrowser() {
  const scripts = [];
  const document = {
    head: {
      appendChild(element) {
        scripts.push(element);
      },
    },
    createElement(tagName) {
      const listeners = new Map();
      const element = {
        tagName,
        src: '',
        async: false,
        addEventListener(type, listener) {
          listeners.set(type, listener);
        },
        fire(type) {
          listeners.get(type)?.();
        },
        remove() {
          const index = scripts.indexOf(element);
          if (index >= 0) scripts.splice(index, 1);
        },
      };
      return element;
    },
    getElementsByTagName: () => [...scripts],
  };
  const window = {};
  globalThis.window = window;
  globalThis.document = document;
  return {window, document, scripts};
}

function fakeApi() {
  return {Player: function Player() {}, PlayerState: {ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5}, loaded: 1};
}

function load() {
  return loadTs('src/features/player/platform/youtubeIframeApi.web.ts');
}

test('the IFrame API script is injected once and every caller resolves on onYouTubeIframeAPIReady', async () => {
  const {window, scripts} = fakeBrowser();
  const earlier = [];
  window.onYouTubeIframeAPIReady = () => earlier.push('existing handler');
  const api = load();
  const first = api.loadYouTubeIframeApi();
  const second = api.loadYouTubeIframeApi();
  assert.equal(first, second);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, API_URL);
  assert.equal(scripts[0].async, true);
  window.YT = fakeApi();
  window.onYouTubeIframeAPIReady();
  assert.equal(await first, window.YT);
  assert.deepEqual(earlier, ['existing handler']);
  assert.equal(await api.loadYouTubeIframeApi(), window.YT);
  assert.equal(scripts.length, 1);
});

test('an API that is already on the page resolves without another script', async () => {
  const {window, scripts} = fakeBrowser();
  window.YT = fakeApi();
  const api = load();
  assert.equal(await api.loadYouTubeIframeApi(), window.YT);
  assert.equal(scripts.length, 0);
});

test('the API times out after 10 s with api_timeout, and a retry injects the script again', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {window, scripts} = fakeBrowser();
  const api = load();
  assert.equal(api.API_TIMEOUT_MS, 10000);
  const attempt = api.loadYouTubeIframeApi();
  t.mock.timers.tick(9999);
  assert.equal(scripts.length, 1);
  t.mock.timers.tick(1);
  await assert.rejects(attempt, {message: 'api_timeout'});
  assert.equal(scripts.length, 0);
  const retry = api.loadYouTubeIframeApi();
  assert.notEqual(retry, attempt);
  assert.equal(scripts.length, 1);
  window.YT = fakeApi();
  window.onYouTubeIframeAPIReady();
  assert.equal(await retry, window.YT);
});

test('a script that fails to load rejects at once with api_timeout', async () => {
  const {scripts} = fakeBrowser();
  const api = load();
  const attempt = api.loadYouTubeIframeApi();
  scripts[0].fire('error');
  await assert.rejects(attempt, {message: 'api_timeout'});
});
