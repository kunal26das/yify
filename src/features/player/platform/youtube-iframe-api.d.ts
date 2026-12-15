export interface YTPlayer {
  playVideo(): void;
  destroy(): void;
}

export interface YTPlayerEvent {
  target: YTPlayer;
  data?: number;
}

export interface YTPlayerVars {
  autoplay?: 0 | 1;
  playsinline?: 0 | 1;
  rel?: 0 | 1;
  controls?: 0 | 1;
  cc_load_policy?: 0 | 1;
  origin?: string;
}

export interface YTPlayerOptions {
  host?: string;
  videoId: string;
  width?: number | string;
  height?: number | string;
  playerVars?: YTPlayerVars;
  events?: {
    onReady?: (event: YTPlayerEvent) => void;
    onStateChange?: (event: YTPlayerEvent) => void;
    onError?: (event: YTPlayerEvent) => void;
  };
}

export interface YTNamespace {
  Player: new (element: HTMLElement, options: YTPlayerOptions) => YTPlayer;
  PlayerState: {ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number};
  loaded?: number;
}

export interface YouTubeWindow {
  YT?: Partial<YTNamespace>;
  onYouTubeIframeAPIReady?: () => void;
}
