import {timer} from './clock';

export class BodyTooLargeError extends Error {
  constructor() {
    super('The body is larger than the cap.');
    this.name = 'BodyTooLargeError';
  }
}

export function declaredLength(headers: Headers): number | null {
  const value = headers.get('content-length');
  if (value === null || !/^\d{1,15}$/.test(value.trim())) return null;
  return Number(value.trim());
}

export function discardBody(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

export async function readBytes(stream: ReadableStream<Uint8Array> | null, maxBytes: number,
  signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  if (stream === null) return new Uint8Array(0);
  const reader = stream.getReader();
  const stop = () => {
    reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', stop, {once: true});
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function cappedStream(source: ReadableStream<Uint8Array>, maxBytes: number, timeoutMs: number): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const deadline = timer(timeoutMs);
  let total = 0;
  let settled = false;
  const settle = () => {
    settled = true;
    deadline.cancel();
  };
  const fail = (controller: ReadableStreamDefaultController<Uint8Array>, error: unknown) => {
    settle();
    reader.cancel(error).catch(() => undefined);
    controller.error(error);
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      deadline.signal.addEventListener('abort', () => {
        if (!settled) fail(controller, deadline.signal.reason);
      }, {once: true});
    },
    async pull(controller) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (error) {
        if (!settled) fail(controller, error);
        return;
      }
      if (settled) return;
      if (result.done) {
        settle();
        controller.close();
        return;
      }
      total += result.value.byteLength;
      if (total > maxBytes) {
        fail(controller, new BodyTooLargeError());
        return;
      }
      controller.enqueue(result.value);
    },
    async cancel(reason) {
      if (settled) return;
      settle();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}

export function utf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
