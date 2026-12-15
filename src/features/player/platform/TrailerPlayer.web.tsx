import type {JSX} from 'react';
import {useEffect, useRef} from 'react';
import type {HostInstance} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {youtubeErrorCode} from '../youtubeErrors';
import type {TrailerPlayerProps} from './TrailerPlayer';
import type {YTPlayer} from './youtube-iframe-api';
import {loadYouTubeIframeApi} from './youtubeIframeApi.web';

export type {TrailerPlayerProps};

export const YOUTUBE_NOCOOKIE_HOST = 'https://www.youtube-nocookie.com';

export function TrailerPlayer({videoId, width, height, captions, onReady, onPlaying, onError, onLoadTimeout}: TrailerPlayerProps): JSX.Element {
  const host = useRef<HostInstance>(null);
  const callbacks = useRef({onReady, onPlaying, onError, onLoadTimeout});

  useEffect(() => {
    callbacks.current = {onReady, onPlaying, onError, onLoadTimeout};
  }, [onReady, onPlaying, onError, onLoadTimeout]);

  useEffect(() => {
    let cancelled = false;
    let player: YTPlayer | null = null;
    let mount: HTMLElement | null = null;
    loadYouTubeIframeApi().then((api) => {
      const node = host.current as unknown as HTMLElement | null;
      if (cancelled || node === null) return;
      mount = document.createElement('div');
      node.appendChild(mount);
      player = new api.Player(mount, {
        host: YOUTUBE_NOCOOKIE_HOST,
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {autoplay: 1, playsinline: 1, rel: 0, controls: 1, cc_load_policy: captions ? 1 : 0, origin: window.location.origin},
        events: {
          onReady: (event) => {
            callbacks.current.onReady();
            event.target.playVideo();
          },
          onStateChange: (event) => {
            if (event.data === api.PlayerState.PLAYING) callbacks.current.onPlaying();
          },
          onError: (event) => callbacks.current.onError(youtubeErrorCode(event.data)),
        },
      });
    }, () => {
      if (!cancelled) callbacks.current.onLoadTimeout();
    });
    return () => {
      cancelled = true;
      player?.destroy();
      mount?.remove();
    };
  }, [videoId, captions]);

  return <View ref={host} style={[styles.frame, {width, height}]}/>;
}

const styles = StyleSheet.create({frame: {overflow: 'hidden'}});
