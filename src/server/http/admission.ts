import {clock} from './clock';
import {getServerState} from './state';

export type AdmissionPool = 'json' | 'img';

export interface BucketLimits {
  capacity: number;
  refillPerMinute: number;
  concurrency: number;
}

export const ADMISSION_LIMITS: Readonly<Record<AdmissionPool | 'isolate', BucketLimits>> = {
  json: {capacity: 120, refillPerMinute: 120, concurrency: 16},
  img: {capacity: 600, refillPerMinute: 600, concurrency: 32},
  isolate: {capacity: 1200, refillPerMinute: 1200, concurrency: 64},
};

export const MAX_TRACKED_CLIENTS = 4096;
export const FULL_TABLE_RETRY_SECONDS = 60;

export type AdmissionResult = {allowed: true; release: () => void} | {allowed: false; retryAfter: number};

export interface Admission {
  acquire(request: Pick<Request, 'headers'>, pool: AdmissionPool, cost: number): AdmissionResult;
}

export interface AdmissionOptions {
  now?: () => number;
  buckets?: Map<string, unknown>;
  limits?: Partial<Record<AdmissionPool | 'isolate', Partial<BucketLimits>>>;
  maximumClients?: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
  active: number;
}

const ISOLATE_KEY = 'isolate';
const IPV4 = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;

export function clientKey(request: Pick<Request, 'headers'>): string {
  const value = request.headers.get('X-Real-IP')?.trim();
  if (!value || value.length > 45 || value.includes('%')) return 'unknown';
  if (IPV4.test(value) && value.split('.').every((part) => Number(part) <= 255)) return value;
  if (value.includes(':') && /^[\da-f:.]+$/i.test(value)) {
    try {
      return new URL(`https://[${value}]/`).hostname;
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

function limitsFor(options: AdmissionOptions, name: AdmissionPool | 'isolate'): BucketLimits {
  return {...ADMISSION_LIMITS[name], ...options.limits?.[name]};
}

function refill(bucket: Bucket, limits: BucketLimits, time: number): void {
  const elapsed = Math.max(0, time - bucket.updatedAt);
  bucket.tokens = Math.min(limits.capacity, bucket.tokens + elapsed * (limits.refillPerMinute / 60_000));
  bucket.updatedAt = Math.max(time, bucket.updatedAt);
}

function waitMs(bucket: Bucket, limits: BucketLimits, cost: number): number {
  return (cost - bucket.tokens) / (limits.refillPerMinute / 60_000);
}

export function createAdmission(options: AdmissionOptions = {}): Admission {
  const now = options.now ?? (() => clock().now());
  const buckets = (options.buckets ?? getServerState().admission) as Map<string, Bucket>;
  const maximumClients = options.maximumClients ?? MAX_TRACKED_CLIENTS;
  const isolateLimits = limitsFor(options, ISOLATE_KEY);

  const sweep = (time: number) => {
    for (const [key, bucket] of buckets) {
      if (key === ISOLATE_KEY) continue;
      const limits = limitsFor(options, key.startsWith('img|') ? 'img' : 'json');
      refill(bucket, limits, time);
      if (bucket.active === 0 && bucket.tokens === limits.capacity) buckets.delete(key);
    }
  };

  return {
    acquire(request, pool, cost) {
      const time = now();
      const limits = limitsFor(options, pool);
      let isolate = buckets.get(ISOLATE_KEY);
      if (isolate === undefined) {
        isolate = {tokens: isolateLimits.capacity, updatedAt: time, active: 0};
        buckets.set(ISOLATE_KEY, isolate);
      }
      refill(isolate, isolateLimits, time);
      const key = `${pool}|${clientKey(request)}`;
      let client = buckets.get(key);
      if (client === undefined) {
        sweep(time);
        if (buckets.size - 1 >= maximumClients) return {allowed: false, retryAfter: FULL_TABLE_RETRY_SECONDS};
        client = {tokens: limits.capacity, updatedAt: time, active: 0};
        buckets.set(key, client);
      }
      refill(client, limits, time);
      const wait = Math.max(waitMs(client, limits, cost), waitMs(isolate, isolateLimits, cost));
      if (wait > 0) return {allowed: false, retryAfter: Math.min(60, Math.max(1, Math.ceil(wait / 1000)))};
      if (client.active + cost > limits.concurrency || isolate.active + cost > isolateLimits.concurrency) {
        return {allowed: false, retryAfter: 1};
      }
      const lease = client;
      const shared = isolate;
      lease.tokens -= cost;
      shared.tokens -= cost;
      lease.active += cost;
      shared.active += cost;
      let released = false;
      return {
        allowed: true,
        release() {
          if (released) return;
          released = true;
          lease.active -= cost;
          shared.active -= cost;
        },
      };
    },
  };
}
