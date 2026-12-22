import recordings from './recordings.json';

export interface CatalogRecording {
  url: string;
  status: number;
  contentType: string;
  json?: unknown;
  text?: string;
}

const RECORDINGS: readonly CatalogRecording[] = (recordings as {responses: CatalogRecording[]}).responses;

function requestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  return input instanceof URL ? input.href : input;
}

export function catalogRecording(url: string): CatalogRecording | undefined {
  return RECORDINGS.find((entry) => entry.url === url);
}

export function recordingResponse(entry: CatalogRecording): Response {
  const body = entry.text ?? JSON.stringify(entry.json);
  return new Response(body, {status: entry.status, headers: {'Content-Type': entry.contentType}});
}

export const catalogFixtureFetch: typeof fetch = async (input, init) => {
  init?.signal?.throwIfAborted();
  const entry = catalogRecording(requestUrl(input));
  if (entry === undefined) return new Response('Not recorded', {status: 404, headers: {'Content-Type': 'text/plain'}});
  return recordingResponse(entry);
};
