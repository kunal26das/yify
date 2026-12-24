import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {TELEMETRY_HOSTS} from './check-web-export.mts';

export interface PreviewCheck {
  path: string;
  status: number;
}

export interface PreviewResult {
  baseUrl: string;
  checks: PreviewCheck[];
}

export interface PreviewOptions {
  timeoutMs?: number;
}

interface PreviewJson {
  v?: unknown;
  ok?: unknown;
  upstream?: unknown;
  title?: {key?: unknown} | null;
}

const APP_NAME: string = JSON.parse(readFileSync(new URL('../config/brand.json', import.meta.url), 'utf8')).appName;

export const PREVIEW_TITLE_PATH = '/title/movie/38698-the-matrix-resurrections';
export const PREVIEW_API_PATH = '/api/v2/title/movie/38698';
export const PREVIEW_LOADER_PATH = '/_expo/loaders/title/movie/38698';
export const PREVIEW_TEMPLATE_TITLE = `Movie | ${APP_NAME}`;

export function isPreviewRequestAllowed(requestUrl: string, previewUrl: string, assetOrigins: readonly string[] = []): boolean {
  try {
    const request = new URL(requestUrl);
    if (!['http:', 'https:'].includes(request.protocol) || request.username || request.password) return false;
    return request.origin === new URL(previewUrl).origin || assetOrigins.includes(request.origin);
  } catch {
    return false;
  }
}

function previewBase(previewUrl: string): URL {
  let base: URL;
  try {
    base = new URL(previewUrl);
  } catch {
    throw new Error('Preview URL must be an absolute HTTP URL');
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('Preview URL must be an HTTP origin without credentials, query, or fragment');
  }
  if (base.pathname !== '/') {
    throw new Error('Preview URL must be the origin root: the v2 web build has no base path (C3.1)');
  }
  return base;
}

export async function checkWebPreview(previewUrl: string, {timeoutMs = 30_000}: PreviewOptions = {}): Promise<PreviewResult> {
  const base = previewBase(previewUrl);
  const checks: PreviewCheck[] = [];
  async function fetchChecked(path: string, contentType: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(path, base);
    let result: Response;
    try {
      result = await fetch(url, {credentials: 'omit', redirect: 'error', ...init, signal: AbortSignal.timeout(timeoutMs)});
    } catch {
      throw new Error(`${url.pathname}: preview request failed, timed out or redirected`);
    }
    if (result.status !== 200) throw new Error(`${url.pathname}: expected HTTP 200, received ${result.status}`);
    if (!result.headers.get('content-type')?.toLowerCase().includes(contentType)) {
      throw new Error(`${url.pathname}: expected ${contentType}; a static server cannot run the API routes`);
    }
    return result;
  }
  async function json(path: string): Promise<PreviewJson | null> {
    const result = await fetchChecked(path, 'application/json', {headers: {accept: 'application/json'}});
    try {
      return await result.json();
    } catch {
      throw new Error(`${new URL(path, base).pathname}: invalid JSON`);
    }
  }

  const health = await json('/api/v2/health');
  if (health?.v !== 2 || health.ok !== true || health.upstream !== 'ok') {
    throw new Error('/api/v2/health: expected {v: 2, ok: true, upstream: "ok"}');
  }
  checks.push({path: '/api/v2/health', status: 200});

  const home = await (await fetchChecked('/', 'text/html')).text();
  if (!home.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.startsWith(APP_NAME)) {
    throw new Error(`/: the page title does not start with ${APP_NAME}`);
  }
  if (!/<div[^>]*\bid="root"/.test(home)) throw new Error('/: the HTML has no root element');
  checks.push({path: '/', status: 200});

  const titleResponse = await fetchChecked(PREVIEW_TITLE_PATH, 'text/html');
  const title = await titleResponse.text();
  if (title.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] !== PREVIEW_TEMPLATE_TITLE || !/<div[^>]*\bid="root"/.test(title)) {
    throw new Error(`${PREVIEW_TITLE_PATH}: expected the prerendered movie template "${PREVIEW_TEMPLATE_TITLE}"; serve the web export with its API routes`);
  }
  if (/<script type="application\/ld\+json">/.test(title) || /<link rel="canonical"/.test(title)) {
    throw new Error(`${PREVIEW_TITLE_PATH}: the template carries JSON-LD or a canonical link; pages are prerendered without per-title metadata`);
  }
  if (!/<meta name="robots" content="[^"]*noindex/.test(title) || !/noindex/i.test(titleResponse.headers.get('x-robots-tag') ?? '')) {
    throw new Error(`${PREVIEW_TITLE_PATH}: movie pages must be noindex in the robots meta and the X-Robots-Tag header`);
  }
  checks.push({path: PREVIEW_TITLE_PATH, status: 200});

  const api = await json(PREVIEW_API_PATH);
  if (api?.v !== 2 || api.title?.key !== 'movie:38698') throw new Error(`${PREVIEW_API_PATH}: invalid title response shape`);
  checks.push({path: PREVIEW_API_PATH, status: 200});

  let loader: Response;
  try {
    loader = await fetch(new URL(PREVIEW_LOADER_PATH, base), {credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeoutMs)});
  } catch {
    throw new Error(`${PREVIEW_LOADER_PATH}: preview request failed, timed out or redirected`);
  }
  await loader.arrayBuffer();
  if (loader.status !== 404 || !loader.headers.get('content-type')?.toLowerCase().includes('text/html')) {
    throw new Error(`${PREVIEW_LOADER_PATH}: expected the 404 not-found page, received ${loader.status}; no page has a loader`);
  }
  checks.push({path: PREVIEW_LOADER_PATH, status: 404});

  return {baseUrl: base.href, checks};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    console.error('usage: node scripts/check-web-preview.mts <preview-origin>');
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(await checkWebPreview(process.argv[2]), null, 2));
      console.log(`Block ${TELEMETRY_HOSTS.join(', ')} in the browser before navigating.`);
    } catch (error) {
      console.error(`Preview is not ready: ${(error as Error).message}. Serve the fixture export with YIFY_API_FIXTURES=1 npx expo serve dist-fixtures --port <port> before browser navigation.`);
      process.exitCode = 1;
    }
  }
}
