export type FetchHandler = (request: Request) => Response | Promise<Response>;

export interface FetchStub {
  requests: Request[];
  urls: string[];
  restore(): void;
}

export function stubFetch(handler: FetchHandler): FetchStub {
  const original = globalThis.fetch;
  const stub: FetchStub = {
    requests: [],
    urls: [],
    restore: () => {
      globalThis.fetch = original;
    },
  };
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    stub.requests.push(request);
    stub.urls.push(request.url);
    request.signal.throwIfAborted();
    return handler(request);
  };
  return stub;
}

export function resetServerState(): void {
  Reflect.deleteProperty(globalThis, '__yifyServer');
}

export function abortable<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
    work.then(resolve, reject);
  });
}
