import {timer} from '@/server/http/clock';
import {getServerState} from '@/server/http/state';
import {UpstreamError} from '@/server/http/upstream';

export const LIMITER_MAX_ACTIVE = 8;
export const LIMITER_MAX_WAIT_MS = 4000;

function releaser(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const {limiter} = getServerState();
    const next = limiter.waiting.shift();
    if (next !== undefined) next();
    else limiter.active = Math.max(0, limiter.active - 1);
  };
}

export function acquireUpstream(signal: AbortSignal): Promise<() => void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  const {limiter} = getServerState();
  if (limiter.active < LIMITER_MAX_ACTIVE) {
    limiter.active += 1;
    return Promise.resolve(releaser());
  }
  return new Promise((resolve, reject) => {
    const wait = timer(LIMITER_MAX_WAIT_MS);
    const leave = () => {
      const index = limiter.waiting.indexOf(grant);
      if (index >= 0) limiter.waiting.splice(index, 1);
      wait.cancel();
      signal.removeEventListener('abort', onAbort);
      wait.signal.removeEventListener('abort', onTimeout);
    };
    const grant = () => {
      leave();
      resolve(releaser());
    };
    const onAbort = () => {
      leave();
      reject(signal.reason);
    };
    const onTimeout = () => {
      leave();
      reject(new UpstreamError('timeout', null, null));
    };
    limiter.waiting.push(grant);
    signal.addEventListener('abort', onAbort, {once: true});
    wait.signal.addEventListener('abort', onTimeout, {once: true});
  });
}
