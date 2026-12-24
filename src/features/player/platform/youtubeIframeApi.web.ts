import type {YouTubeWindow, YTNamespace} from './youtube-iframe-api';

export const YOUTUBE_IFRAME_API_URL = 'https://www.youtube.com/iframe_api';
export const API_TIMEOUT_MS = 10_000;
export const API_TIMEOUT = 'api_timeout';

let pending: Promise<YTNamespace> | null = null;

function loadedApi(win: YouTubeWindow): YTNamespace | null {
  const api = win.YT;
  return api !== undefined && typeof api.Player === 'function' && api.PlayerState !== undefined ? (api as YTNamespace) : null;
}

function findScript(): HTMLScriptElement | null {
  for (const script of document.getElementsByTagName('script')) {
    if (script.src === YOUTUBE_IFRAME_API_URL) return script;
  }
  return null;
}

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  const win = window as unknown as YouTubeWindow;
  const loaded = loadedApi(win);
  if (loaded !== null) return Promise.resolve(loaded);
  if (pending !== null) return pending;
  const attempt = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let script = findScript();
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pending === attempt) pending = null;
      script?.remove();
      reject(new Error(API_TIMEOUT));
    };
    const timer = setTimeout(fail, API_TIMEOUT_MS);
    const previous = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      if (typeof previous === 'function') previous();
      const api = loadedApi(win);
      if (settled || api === null) return;
      settled = true;
      clearTimeout(timer);
      resolve(api);
    };
    if (script === null) {
      script = document.createElement('script');
      script.src = YOUTUBE_IFRAME_API_URL;
      script.async = true;
      script.addEventListener('error', fail);
      document.head.appendChild(script);
    }
  });
  pending = attempt;
  return attempt;
}
