import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {YoutubeIframeProps} from 'react-native-youtube-iframe';
import {React, act, createKit, hosts, render, spy} from '../../../core/ui/testing/kit.mts';

function setup() {
  const kit = createKit();
  function YoutubeIframe(props: YoutubeIframeProps) {
    return React.createElement('YoutubeIframe', props);
  }
  const mod = kit.load<typeof import('@/features/player/platform/TrailerPlayer')>('src/features/player/platform/TrailerPlayer.tsx', {'react-native-youtube-iframe': {__esModule: true, default: YoutubeIframe}});
  const {YOUTUBE_WEB_VIEW_PROPS} = kit.load<typeof import('@/features/player/platform/youtubeWebView')>('src/features/player/platform/youtubeWebView.ts');
  const callbacks = {onReady: spy(), onPlaying: spy(), onError: spy(), onLoadTimeout: spy()};
  const view = render(React.createElement(mod.TrailerPlayer, {videoId: 'FVI84Dfx2-I', width: 390, height: 219, captions: true, ...callbacks}));
  const iframe = () => hosts(view.root, 'YoutubeIframe')[0];
  return {mod, callbacks, view, iframe, YOUTUBE_WEB_VIEW_PROPS};
}

test('the Android player is react-native-youtube-iframe with the ported WebView props and plays only after onReady', () => {
  const {callbacks, view, iframe, YOUTUBE_WEB_VIEW_PROPS} = setup();
  assert.equal(iframe().props.videoId, 'FVI84Dfx2-I');
  assert.equal(iframe().props.width, 390);
  assert.equal(iframe().props.height, 219);
  assert.equal(iframe().props.play, false);
  assert.equal(iframe().props.forceAndroidAutoplay, true);
  assert.deepEqual(iframe().props.initialPlayerParams, {controls: true, rel: false, showClosedCaptions: true});
  assert.deepEqual(iframe().props.webViewProps, YOUTUBE_WEB_VIEW_PROPS);
  act(() => iframe().props.onReady());
  assert.equal(iframe().props.play, true);
  assert.equal(callbacks.onReady.calls.length, 1);
  act(() => iframe().props.onChangeState('buffering'));
  act(() => iframe().props.onChangeState('playing'));
  assert.equal(callbacks.onPlaying.calls.length, 1);
  act(() => iframe().props.onError('embed_not_allowed'));
  act(() => iframe().props.onError(undefined));
  assert.deepEqual(callbacks.onError.calls, [['embed_not_allowed'], ['unknown']]);
  view.unmount();
});

test('no onReady within 15 s reports the load timeout; a ready player never times out', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const stuck = setup();
  assert.equal(stuck.mod.READY_TIMEOUT_MS, 15000);
  act(() => t.mock.timers.tick(14999));
  assert.equal(stuck.callbacks.onLoadTimeout.calls.length, 0);
  act(() => t.mock.timers.tick(1));
  assert.equal(stuck.callbacks.onLoadTimeout.calls.length, 1);
  const ready = setup();
  act(() => ready.iframe().props.onReady());
  act(() => t.mock.timers.tick(20000));
  assert.equal(ready.callbacks.onLoadTimeout.calls.length, 0);
});
