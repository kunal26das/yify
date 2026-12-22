import type {JSX} from 'react';
import {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import YoutubeIframe from 'react-native-youtube-iframe';
import type {YouTubeErrorCode} from '../youtubeErrors';
import {youtubeErrorCode} from '../youtubeErrors';
import {YOUTUBE_WEB_VIEW_PROPS} from './youtubeWebView';

export interface TrailerPlayerProps {
  videoId: string;
  width: number;
  height: number;
  captions: boolean;
  onReady: () => void;
  onPlaying: () => void;
  onError: (code: YouTubeErrorCode) => void;
  onLoadTimeout: () => void;
}

export const READY_TIMEOUT_MS = 15_000;

export function TrailerPlayer({videoId, width, height, captions, onReady, onPlaying, onError, onLoadTimeout}: TrailerPlayerProps): JSX.Element {
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const timeoutRef = useRef(onLoadTimeout);

  useEffect(() => {
    timeoutRef.current = onLoadTimeout;
  }, [onLoadTimeout]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!readyRef.current) timeoutRef.current();
    }, READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View collapsable={false} style={[styles.frame, {width, height}]}>
      <YoutubeIframe
        videoId={videoId}
        width={width}
        height={height}
        play={ready}
        forceAndroidAutoplay
        initialPlayerParams={{controls: true, rel: false, showClosedCaptions: captions}}
        webViewProps={YOUTUBE_WEB_VIEW_PROPS}
        onReady={() => {
          readyRef.current = true;
          setReady(true);
          onReady();
        }}
        onChangeState={(state: string) => {
          if (state === 'playing') onPlaying();
        }}
        onError={(error: string) => onError(youtubeErrorCode(error))}
      />
    </View>
  );
}

const styles = StyleSheet.create({frame: {overflow: 'hidden', justifyContent: 'center'}});
